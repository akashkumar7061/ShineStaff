// What the admin and the worker do to customer-app bookings (parity spec G,
// H). S3 and S4 put these behind ShineStaff's admin and worker screens; the
// rules live here so every screen gives the same result. Ported from the
// app's FakeApi `admin…` methods.
//
// Errors are AdminError (shown in ShineStaff, never to customers).

import mongoose from 'mongoose';
import Job, { IJob } from '../../models/Job';
import Leave from '../../models/Leave';
import User from '../../models/User';
import Settings from '../../models/Settings';
import { legKm } from './distance';
import { AppSettings } from '../models/AppSettings';
import { CarType } from '../models/catalog';
import { AppCustomer, AppMessage, ClosedDay, PlanSubscription } from '../models/customer';
import WhatsAppSetting from '../../models/WhatsAppSetting';
import { handSentText, ManualWhatsApp } from '../whatsapp/manual';
import { AdminError } from '../errors';
import { CAR_NAMES } from '../rules/pricing';
import { renderMessage } from '../messageTemplates';
import { invoiceUrl } from '../invoice/invoice';
import { interval, overlaps, plan as planDay } from '../rules/planner';
import { addDays, clockLabel, dayLabel, hhmm, isDateKey, istDate, isoIst, now, parseStaffSlot, timeRangeLabel } from '../time';
import {
  addCredit,
  appState,
  getCustomer,
  ist,
  isUpcoming,
  JobDoc,
  logNote,
  queueMessage,
  randomCode,
  returnCredit,
  saveJob,
  setState,
  withDayLock,
  confirmedParams,
} from './common';
import { loadDay, planSettings } from './day';
import {
  BookingIn,
  bookingView,
  createBooking,
  isFirstBooking,
  slotsFor,
  durationOf,
  findService,
  placeJob,
  price,
  releaseCoupon,
  requestOf,
  settings,
} from './bookings';

const jobByRef = async (ref: string): Promise<JobDoc> => {
  const j = await Job.findOne({ source: 'app', 'app.ref': ref });
  if (!j) throw new AdminError(`No booking ${ref}`);
  return j;
};

const wrongState = (j: IJob) => new AdminError(`Booking ${j.app!.ref} is ${appState(j)}`);

/** All customer-app bookings, newest first. */
export const allBookings = async () => {
  const s = await settings();
  const jobs = await Job.find({ source: 'app' }).sort({ _id: -1 });
  const out = [];
  for (const j of jobs) out.push({ ...(await bookingView(j, s)), workerId: j.workerId ? String(j.workerId) : null });
  return out;
};

/** Worker assigned to a booking (admin only; never sent to customers). */
export const workerOf = async (ref: string): Promise<string | null> => {
  const j = await jobByRef(ref);
  return j.workerId ? String(j.workerId) : null;
};

/** Requests past their hold time (admin alert, H6). */
export const overdue = async (): Promise<string[]> => {
  const t = now();
  const jobs = await Job.find({ source: 'app', status: 'pending', workerId: null }).lean();
  return jobs
    .filter((j) => appState(j) === 'requested' && !(j.app?.holdUntil && new Date(j.app.holdUntil) > t))
    .map((j) => j.app!.ref);
};

// ── Suggested worker (G2) ─────────────────────────────────────────────────────


const hasPoint = (p: unknown): p is { lat: number; lng: number } =>
  !!p && typeof (p as { lat?: unknown }).lat === 'number' && typeof (p as { lng?: unknown }).lng === 'number';

export interface WorkerOption {
  workerId: string;
  name: string;
  fits: boolean;
  jobsThatDay: number;
  /** Km from the worker's previous job that day (or home); null without a map pin. */
  km: number | null;
  /** True: driving distance from Google Maps. False: straight line (no Maps key, or Google didn't answer). */
  road: boolean;
  from: 'previousJob' | 'home' | null;
  overLimit: boolean;
}

/**
 * Every worker who could take the job, best first: fits the day, then the
 * shortest distance from their previous job (or home), then fewer jobs.
 * Driving distance when Company Settings has a Google Maps key, otherwise
 * straight lines (./distance.ts).
 */
export const workerOptions = async (ref: string): Promise<WorkerOption[]> => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  const day = j.date!;
  const load = await loadDay(s, day, j.id);
  const ps = planSettings(s);
  const candidate = { ref: a.ref, start: a.startMinute, duration: a.durationMinutes, detailing: Boolean(a.detailing) };
  const target = hasPoint(a.address?.pin) ? a.address.pin : hasPoint(j.location) ? j.location : null;

  const dayJobs = await Job.find({ date: day, workerId: { $ne: null }, status: { $nin: ['cancelled', 'rejected', 'missed'] }, _id: { $ne: j._id } })
    .select('workerId location timeSlot app.startMinute')
    .lean();
  const users = await User.find({ _id: { $in: load.workers.map((w) => w.id) } }).select('_id homeLocation').lean();
  const home = new Map(users.map((u) => [String(u._id), u.homeLocation]));

  const s2 = await Settings.findOne({ settingsId: 'global' }).select('googleMapsApiKey').lean();
  const mapsKey = (s2?.googleMapsApiKey ?? '').trim();
  const out: WorkerOption[] = [];
  for (const w of load.workers) {
    if (candidate.detailing && !w.detailing) continue;
    const fits = planDay(ps, load, candidate, new Map([[a.ref, w.id]])) !== null;
    const mine = dayJobs.filter((x) => String(x.workerId) === w.id);
    const startOf = (x: (typeof mine)[number]) => x.app?.startMinute ?? parseStaffSlot(x.timeSlot)?.start ?? 0;
    const before = mine.filter((x) => startOf(x) < a.startMinute && hasPoint(x.location)).sort((p, q) => startOf(q) - startOf(p))[0];
    let dist: number | null = null;
    let road = false;
    let from: WorkerOption['from'] = null;
    const start = target && before && hasPoint(before.location) ? before.location : target && hasPoint(home.get(w.id)) ? home.get(w.id) : null;
    if (target && start && hasPoint(start)) {
      const leg = await legKm(start, target, mapsKey);
      dist = leg.km;
      road = leg.road;
      from = start === before?.location ? 'previousJob' : 'home';
    }
    out.push({ workerId: w.id, name: w.name ?? '', fits, jobsThatDay: mine.length, km: dist, road, from, overLimit: dist !== null && dist > s.maxLegKm });
  }
  out.sort(
    (p, q) =>
      Number(q.fits) - Number(p.fits) ||
      (p.km ?? Number.MAX_VALUE) - (q.km ?? Number.MAX_VALUE) ||
      p.jobsThatDay - q.jobsThatDay
  );
  return out;
};

/** The worker the Confirm button uses: the best option that fits. */
export const suggestWorker = async (ref: string): Promise<string | null> =>
  (await workerOptions(ref)).find((o) => o.fits)?.workerId ?? null;

/**
 * One-tap Confirm (H2): assigns the worker (the admin's pick, or the
 * suggested one), confirms, queues the WhatsApp. Also reassigns a job whose
 * worker dropped out.
 */
export const confirm = async (ref: string, by = 'admin', workerId?: string) => {
  const s = await settings();
  const j0 = await jobByRef(ref);
  const pick = workerId ?? (await suggestWorker(ref)) ?? undefined;
  return withDayLock(j0.date!, async () => {
    const j = await jobByRef(ref);
    const a = j.app!;
    const state = appState(j);
    const reassign = state === 'confirmed' && a.needsReassign;
    if (state !== 'requested' && !reassign) throw wrongState(j);
    const candidate = { ref: a.ref, start: a.startMinute, duration: a.durationMinutes, detailing: Boolean(a.detailing) };
    const load = await loadDay(s, j.date!, j.id);
    const placed =
      (pick ? planDay(planSettings(s), load, candidate, new Map([[a.ref, pick]])) : null) ??
      (workerId ? null : planDay(planSettings(s), load, candidate));
    if (!placed) {
      throw new AdminError(workerId ? 'That worker is not free for this job' : `No worker is free for ${ref}`);
    }
    placeJob(s, j, j.date!, a.startMinute, placed.paused.has(a.ref), placed.worker.get(a.ref)!);
    a.needsReassign = false;
    a.holdUntil = null;
    if (reassign) {
      j.timeline = [...(j.timeline ?? []), { status: j.status, timestamp: now(), remarks: 'Worker reassigned', updatedBy: by }];
    } else {
      setState(j, 'confirmed', 'Confirmed', by);
    }
    await saveJob(j);
    if (!reassign) {
      const params = confirmedParams(j, j.date!, a.startMinute);
      await queueMessage(a.phone, 'booking_confirmed', params, j._id);
      // The person at the car, when the booker asked us to tell them (A8).
      if (a.recipient?.notify && a.recipient?.consentAt && a.recipient.phone !== a.phone) {
        await queueMessage(a.recipient.phone, 'booking_confirmed', params, j._id);
      }
    }
    return bookingView(j, s);
  });
};

/** The team offers another time (contract 2.1). Releases the worker. */
export const offerTime = async (
  ref: string,
  slot: { date: string; start: number },
  reason: 'rain' | 'noWorker' | 'customerAsked' | 'other' = 'noWorker',
  message: string | null = null,
  by = 'admin'
) => {
  if (!isDateKey(slot.date)) throw new AdminError('Pick a valid date');
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  const state = appState(j);
  if (!isUpcoming(state) || state === 'inService') throw wrongState(j);
  j.workerId = undefined as never;
  a.needsReassign = false;
  a.openRequest = null;
  a.offer = {
    slot: {
      date: slot.date,
      start: hhmm(slot.start),
      end: hhmm(slot.start + a.durationMinutes),
      label: timeRangeLabel(slot.start, slot.start + a.durationMinutes),
      open: true,
    },
    reason,
    expiresAt: isoIst(new Date(now().getTime() + s.offerHours * 3_600_000)),
  };
  a.teamMessage = message;
  setState(j, 'rescheduleNeeded', 'Team offered another time', by);
  await saveJob(j);
  await queueMessage(a.phone, 'time_offered', [a.ref, dayLabel(slot.date), clockLabel(slot.start)], j._id);
  return bookingView(j, s);
};

/** Rain (J6): offer another time, give rain credit, extend a plan. */
export const rain = async (ref: string, slot: { date: string; start: number }, by = 'admin') => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  await addCredit(s, a.phone, s.rainCredit, 'rain', 'Rain: wash postponed', { bookingRef: ref });
  if (a.planSubId) {
    const sub = await PlanSubscription.findById(a.planSubId);
    if (sub?.endsOn) {
      sub.endsOn = addDays(sub.endsOn, s.planMissExtensionDays);
      await sub.save();
    }
  }
  const tpl = s.messageTemplates?.find((t) => t.kind === 'rain');
  const text = tpl
    ? renderMessage(tpl.text, await templateValues(j))
    : 'Rain expected. Is your car in covered parking?';
  return offerTime(ref, slot, 'rain', text, by);
};

export const onTheWay = async (ref: string, by = 'worker') => {
  const s = await settings();
  const j = await jobByRef(ref);
  if (appState(j) !== 'confirmed' || !j.workerId) throw wrongState(j);
  setState(j, 'onTheWay', 'Expert on the way', by);
  await saveJob(j);
  return bookingView(j, s);
};

export const start = async (ref: string, by = 'worker') => {
  const s = await settings();
  const j = await jobByRef(ref);
  const state = appState(j);
  if ((state !== 'onTheWay' && state !== 'confirmed') || !j.workerId) throw wrongState(j);
  if (j.app!.pendingChange) throw new AdminError('Waiting for the customer to accept a change');
  j.startedAt = now();
  setState(j, 'inService', 'Work started', by);
  await saveJob(j);
  return bookingView(j, s);
};

const nextInvoiceNumber = async (): Promise<string> => {
  const st = await AppSettings.findOneAndUpdate({ settingsId: 'app' }, { $inc: { invoiceSeq: 1 } }, { new: true, upsert: true });
  return `${st.invoicePrefix}${String(st.invoiceSeq).padStart(6, '0')}`;
};

/** Complete + payment: GST invoice, cashback, referral, plan, late fee. */
export const complete = async (ref: string, method: 'cash' | 'upi' = 'cash', by = 'worker') => {
  const j = await jobByRef(ref);
  if (appState(j) !== 'inService') throw wrongState(j);
  await completionEffects(j, method, by);
  return bookingView(j, await settings());
};

/**
 * Everything that happens when an app job is done, whichever screen marked
 * it (this API, the worker's "Submit Completed Cleanup" or the admin's
 * manual complete): customer history, payment, GST invoice number, late fee
 * cleared, cashback, referral reward, plan start, WhatsApp. Runs once.
 */
export const completionEffects = async (j: JobDoc, method: 'cash' | 'upi' | null, by: string): Promise<void> => {
  const s = await settings();
  const a = j.app!;
  if (a.invoice) return; // already done
  const ref = a.ref;
  const firstDone = !(await Job.exists({ source: 'app', 'app.phone': a.phone, status: 'completed', _id: { $ne: j._id } }));
  setState(j, 'completed', 'Completed', by);
  j.completedAt = j.completedAt ?? now();
  if (method) {
    j.paymentStatus = 'received';
    j.paymentMode = method === 'upi' ? 'upi_online' : 'cash';
  }
  const number = await nextInvoiceNumber();
  a.invoice = { number, url: invoiceUrl(a.ref) };
  await saveJob(j);

  const c = await AppCustomer.findOne({ phone: a.phone });
  if (c) {
    c.lateFeeDue = Math.max(0, c.lateFeeDue - (a.bill.lateCancelFee ?? 0));
    await c.save();
  }
  const cashback = Math.floor((a.bill.total * s.cashbackPercent) / 100);
  await addCredit(s, a.phone, cashback, 'cashback', `${s.cashbackPercent}% of ${a.ref}`, { bookingRef: ref });
  if (c?.referredBy && !c.referralRewarded && firstDone && a.bill.subtotal >= s.referralMinBill) {
    const r = await AppCustomer.updateOne({ _id: c._id, referralRewarded: false }, { $set: { referralRewarded: true } });
    if (r.modifiedCount === 1) {
      await addCredit(s, a.phone, s.referralReward, 'referral', 'Referral reward', { bookingRef: ref });
      // Not to an account that was deleted since.
      if (await AppCustomer.exists({ phone: c.referredBy })) {
        await addCredit(s, c.referredBy, s.referralReward, 'referral', 'A friend joined with your code');
      }
    }
  }
  if (a.planSubId) {
    const sub = await PlanSubscription.findById(a.planSubId);
    if (sub && !sub.paid) {
      sub.paid = true;
      sub.startsOn = j.date!;
      sub.endsOn = addDays(j.date!, sub.days - 1);
      await sub.save();
    }
  }
  await queueMessage(a.phone, 'invoice', [number, a.ref, a.bill.total, cashback], j._id);
};

/**
 * The team cancels a booking from ShineStaff's own job screens (not a
 * customer request): no fee, credit and coupon come back, the customer is told.
 */
export const teamCancel = async (j: JobDoc, reason: string, by = 'admin'): Promise<void> => {
  const s = await settings();
  const a = j.app!;
  if (!isUpcoming(appState(j))) throw wrongState(j);
  a.offer = null;
  a.openRequest = null;
  a.pendingChange = null;
  a.teamMessage = reason;
  await returnCredit(s, j);
  await releaseCoupon(j);
  j.cancelReason = reason;
  setState(j, 'cancelled', `Cancelled by the team: ${reason}`, by);
  await saveJob(j);
  await queueMessage(a.phone, 'booking_cancelled', [a.ref, reason], j._id);
};

/** H9: customer not available. First time free, then the fee on the next booking. */
export const missed = async (ref: string, by = 'worker') => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  if (!['confirmed', 'onTheWay'].includes(appState(j))) throw wrongState(j);
  const c = await AppCustomer.findOneAndUpdate({ phone: a.phone }, { $inc: { noShows: 1 } }, { new: true });
  const fee = (c?.noShows ?? 1) > 1 ? s.cancelFee : 0;
  if (fee > 0) await AppCustomer.updateOne({ phone: a.phone }, { $inc: { lateFeeDue: fee } });
  await returnCredit(s, j);
  setState(j, 'missed', fee > 0 ? `Customer not available: ₹${fee} on the next booking` : 'Customer not available', by);
  await saveJob(j);
  await queueMessage(
    a.phone,
    'missed',
    [a.ref, fee > 0 ? `A ₹${fee} fee will be added to your next booking.` : 'There is no fee this time.'],
    j._id
  );
  return bookingView(j, s);
};

/** The admin turns down a request with a reason the customer sees. */
export const reject = async (ref: string, reason: string, by = 'admin') => {
  if (!reason.trim()) throw new AdminError('Add a reason for the customer');
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  const state = appState(j);
  if (state !== 'requested' && state !== 'rescheduleNeeded') throw wrongState(j);
  a.teamMessage = reason;
  a.offer = null;
  await returnCredit(s, j);
  await releaseCoupon(j);
  setState(j, 'unableToServe', reason, by);
  await saveJob(j);
  await queueMessage(a.phone, 'team_message', [a.ref, reason.replace(/\s+/g, ' ').trim()], j._id);
  return bookingView(j, s);
};

/**
 * H11: wrong car size on site. Returns null (and changes nothing) when the
 * bigger job doesn't fit before the worker's next job or closing time: the
 * admin then moves the next job or offers a new time.
 */
export const carSize = async (ref: string, to: CarType, by = 'worker') => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  if (!['confirmed', 'onTheWay'].includes(appState(j))) throw wrongState(j);
  const svc = await findService(a.serviceId);
  if (!svc) throw new AdminError('Service not found');
  const r = requestOf(j, { car: { type: to, model: a.carModel } });
  const newDuration = durationOf(svc, to, r.extras);
  const pause = a.lunchPause ? s.lunchMinutes : 0;
  if (a.startMinute + newDuration + pause > s.close) return null;
  if (j.workerId) {
    const mine = interval(planSettings(s), a.startMinute, newDuration + pause);
    const load = await loadDay(s, j.date!, j.id);
    if ((load.fixed.get(String(j.workerId)) ?? []).some((x) => overlaps(x, mine))) return null;
  }
  const sub = a.planSubId ? await PlanSubscription.findById(a.planSubId) : null;
  const p = await price(s, a.phone, r, svc, a.address, { excludeJobId: j.id, plan: sub, excludedCreditUsed: a.creditUsed });
  a.pendingChange = {
    id: `CH-${randomCode(6)}`,
    kind: 'carSize',
    from: a.carType,
    to,
    newBill: p.bill,
    newDurationMinutes: newDuration,
    expiresAt: isoIst(new Date(now().getTime() + s.changeMinutes * 60_000)),
  };
  logNote(j, `Car size on site: ${CAR_NAMES[to]}`, by);
  await saveJob(j);
  return bookingView(j, s);
};

/** Approves the customer's open request (cancel, change time, keep as planned). */
export const approveRequest = async (ref: string, by = 'admin') => {
  const s = await settings();
  const j0 = await jobByRef(ref);
  const req = j0.app!.openRequest;
  if (!req) throw new AdminError(`No open request on ${ref}`);
  const day: string = req.kind === 'changeTime' ? req.slot.date : j0.date!;
  return withDayLock(day, async () => {
    const j = await jobByRef(ref);
    const a = j.app!;
    const place = async (date: string, startMin: number) =>
      planDay(planSettings(s), await loadDay(s, date, j.id), {
        ref: a.ref,
        start: startMin,
        duration: a.durationMinutes,
        detailing: Boolean(a.detailing),
      });
    if (req.kind === 'cancel') {
      if (req.fee > 0) await AppCustomer.updateOne({ phone: a.phone }, { $inc: { lateFeeDue: req.fee } });
      await returnCredit(s, j);
      a.openRequest = null;
      j.workerId = undefined as never;
      j.cancelReason = req.reason ?? '';
      setState(j, 'cancelled', req.fee > 0 ? `Cancelled: ₹${req.fee} on the next booking` : 'Cancelled', by);
    } else if (req.kind === 'changeTime') {
      const startMin = Number(req.slot.start.slice(0, 2)) * 60 + Number(req.slot.start.slice(3, 5));
      const placed = await place(req.slot.date, startMin);
      if (!placed) throw new AdminError('That time is no longer free');
      const wasRequested = appState(j) === 'requested';
      placeJob(s, j, req.slot.date, startMin, placed.paused.has(a.ref), wasRequested ? null : placed.worker.get(a.ref)!);
      a.openRequest = null;
      a.offer = null;
      if (wasRequested) logNote(j, 'Time changed', by);
      else setState(j, 'confirmed', 'Time changed', by);
    } else {
      a.openRequest = null;
      a.offer = null;
      const placed = await place(j.date!, a.startMinute);
      if (!placed) throw new AdminError('No worker is free at the original time');
      placeJob(s, j, j.date!, a.startMinute, placed.paused.has(a.ref), placed.worker.get(a.ref)!);
      setState(j, 'confirmed', 'Wash kept as planned', by);
    }
    await saveJob(j);
    return bookingView(j, s);
  });
};

/** Declines the open request with a message to the customer. */
/** {name} {ref} {day} {time} of a booking, for message templates. */
export const templateValues = async (j: JobDoc) => {
  const a = j.app!;
  const c = await AppCustomer.findOne({ phone: a.phone }).select('name').lean();
  return { name: c?.name ?? '', ref: a.ref, day: dayLabel(j.date!), time: clockLabel(a.startMinute) };
};

/**
 * A message from the team (G5): shown on the booking in the app and sent on
 * WhatsApp ("Update on your booking"). For running late, rain or anything else.
 */
export const messageCustomer = async (ref: string, text: string, by = 'admin', whatsapp = true) => {
  const msg = text.replace(/\s+/g, ' ').trim();
  if (!msg) throw new AdminError('Write the message');
  if (msg.length > 300) throw new AdminError('Keep the message under 300 letters');
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  a.teamMessage = msg;
  logNote(j, msg, by);
  await saveJob(j);
  if (whatsapp) await queueMessage(a.phone, 'team_message', [a.ref, msg], j._id);
  return bookingView(j, s);
};

export const declineRequest = async (ref: string, message: string, by = 'admin') => {
  const s = await settings();
  const j = await jobByRef(ref);
  if (!j.app!.openRequest) throw new AdminError(`No open request on ${ref}`);
  j.app!.openRequest = null;
  j.app!.teamMessage = message;
  logNote(j, message, by);
  await saveJob(j);
  await queueMessage(j.app!.phone, 'team_message', [j.app!.ref, message.replace(/\s+/g, ' ').trim()], j._id);
  return bookingView(j, s);
};

/**
 * Worker sick or vehicle broken (G4, H8): records a day of leave and marks
 * their app jobs that day for a new worker. Customers keep seeing Confirmed.
 */
export const workerUnavailable = async (
  workerId: string,
  day: string,
  reason = 'Unavailable (marked by admin)'
): Promise<{ moved: string[]; inProgress: string[]; otherJobs: number }> => {
  if (!mongoose.isValidObjectId(workerId) || !isDateKey(day)) throw new AdminError('Pick a worker and a day');
  const worker = await User.findOne({ _id: workerId, role: 'worker' }).select('_id').lean();
  if (!worker) throw new AdminError('Worker not found');
  // One day of leave, unless an approved leave already covers it.
  const covering = await Leave.findOne({
    workerId,
    status: 'approved',
    startDate: { $lte: istDate(day, 23 * 60 + 59) },
    endDate: { $gte: istDate(day) },
  }).lean();
  if (!covering) await Leave.create({ workerId, startDate: istDate(day), endDate: istDate(day), reason, status: 'approved' });

  const moved: string[] = [];
  const inProgress: string[] = [];
  const jobs = await Job.find({ source: 'app', workerId, date: day });
  for (const j of jobs) {
    const state = appState(j);
    if (state === 'onTheWay' || state === 'inService') {
      // Already under way: the office sorts these out by phone.
      inProgress.push(j.app!.ref);
      continue;
    }
    if (state !== 'confirmed') continue;
    j.workerId = undefined as never;
    j.app!.needsReassign = true;
    j.timeline = [...(j.timeline ?? []), { status: j.status, timestamp: now(), remarks: 'Worker unavailable: needs a new worker', updatedBy: 'admin' }];
    await saveJob(j);
    moved.push(j.app!.ref);
  }
  // Jobs made in ShineStaff stay with the worker; the admin moves them in Job Scheduling.
  const otherJobs = await Job.countDocuments({
    workerId,
    date: day,
    source: { $ne: 'app' },
    status: { $in: ['pending', 'accepted', 'on_the_way', 'started', 'rescheduled'] },
  });
  return { moved, inProgress, otherJobs };
};

export const closeDay = async (day: string, reason: string, by = 'admin'): Promise<void> => {
  if (!isDateKey(day) || !reason.trim()) throw new AdminError('Pick a day and a reason');
  await ClosedDay.updateOne({ date: day }, { $set: { reason, createdBy: by } }, { upsert: true });
};

export const reopenDay = async (day: string): Promise<void> => {
  await ClosedDay.deleteOne({ date: day });
};

export const goodwill = async (phone: string, amount: number, reason: string, by = 'admin'): Promise<void> => {
  if (!Number.isInteger(amount) || amount <= 0 || !reason.trim()) throw new AdminError('Enter an amount and a reason');
  await addCredit(await settings(), phone, amount, 'goodwill', reason, { createdBy: by });
};

// ── Inbox (G1) and the admin's view of a booking ──────────────────────────────

/** The customer-facing booking plus what only the team sees. */
export const adminView = async (j: JobDoc) => {
  const s = await settings();
  const a = j.app!;
  const view = await bookingView(j, s);
  const customer = await AppCustomer.findOne({ phone: a.phone }).lean();
  const worker = j.workerId ? await User.findById(j.workerId).select('name').lean() : null;
  const created = j.timeline?.[0]?.timestamp ?? (j as unknown as { createdAt: Date }).createdAt;
  const t = now();
  const pin = a.address?.pin;
  return {
    ...view,
    jobId: j.id as string, // ShineStaff job, for its own job screens
    phone: a.phone,
    customerName: customer?.name ?? '',
    noShows: customer?.noShows ?? 0,
    firstBooking: await isFirstBooking(a.phone, j.id),
    workerId: j.workerId ? String(j.workerId) : null,
    workerName: worker?.name ?? null,
    needsReassign: Boolean(a.needsReassign),
    waitingMinutes: Math.max(0, Math.round((t.getTime() - new Date(created).getTime()) / 60_000)),
    overdue: view.status === 'requested' && !(a.holdUntil && new Date(a.holdUntil) > t),
    mapUrl: pin ? `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}` : null,
    /** What a cancel would cost if asked now (shown on cancel cards). */
    feeIfCancelledNow:
      (istDate(j.date!, a.startMinute).getTime() - t.getTime()) / 60_000 < s.cancelFeeHours * 60 ? s.cancelFee : 0,
  };
};
export type AdminBookingView = Awaited<ReturnType<typeof adminView>>;

export type InboxKind = 'newRequest' | 'customerRequest' | 'reassign' | 'needsNewTime' | 'carSizeWaiting' | 'invoiceNotSent';

/** How far back the Inbox looks for invoices still to send. */
export const INVOICE_LOOKBACK_DAYS = 7;

/**
 * Completed app bookings whose invoice hasn't reached the customer. While
 * WhatsApp is in test mode, until an admin sends it by hand; once the server
 * sends WhatsApp itself, only when that message failed.
 */
export const invoicesNotSent = async () => {
  const testMode = (await WhatsAppSetting.findOne({ settingId: 'global' }).select('useMockApi').lean())?.useMockApi ?? true;
  const jobs = await Job.find({
    source: 'app',
    status: 'completed',
    'app.accountDeletedAt': null,
    'app.invoice': { $ne: null },
    'app.invoiceHandSentAt': null,
    completedAt: { $gte: new Date(now().getTime() - INVOICE_LOOKBACK_DAYS * 24 * 3_600_000) },
  });
  if (testMode) return jobs;
  const failed = await AppMessage.find({ template: 'invoice', status: 'failed', jobId: { $in: jobs.map((j) => j._id) } })
    .select('jobId')
    .lean();
  const ids = new Set(failed.map((m) => String(m.jobId)));
  return jobs.filter((j) => ids.has(String(j._id)));
};

/** The invoice message for an admin to send by hand from their WhatsApp. */
const invoiceDraft = async (j: IJob & { _id: unknown }): Promise<ManualWhatsApp | null> => {
  const a = j.app!;
  const m = await AppMessage.findOne({ jobId: j._id, template: 'invoice', phone: a.phone }).sort({ _id: -1 }).select('text template').lean();
  return m ? { phone: `91${a.phone}`, text: handSentText(m, a.ref) } : null;
};

/** The admin sent the invoice by hand: it leaves the Inbox. */
export const markInvoiceSent = async (ref: string): Promise<void> => {
  const j = await jobByRef(ref);
  if (!j.app!.invoice) throw new AdminError(`No invoice yet for ${ref}`);
  await Job.updateOne({ _id: j._id }, { $set: { 'app.invoiceHandSentAt': now() } });
};

/**
 * Everything that needs a decision, most urgent first: overdue requests,
 * then by how long they have waited.
 */
export const inbox = async (): Promise<Array<{ kind: InboxKind; booking: AdminBookingView; whatsapp?: ManualWhatsApp | null }>> => {
  const t = now();
  const jobs = await Job.find({
    source: 'app',
    status: { $in: ['pending', 'accepted', 'pending_reschedule', 'postponed', 'on_the_way'] },
  });
  const items: Array<{ kind: InboxKind; booking: AdminBookingView; whatsapp?: ManualWhatsApp | null }> = [];
  for (const j of jobs) {
    const a = j.app!;
    const state = appState(j);
    let kind: InboxKind | null = null;
    if (a.openRequest) kind = 'customerRequest';
    else if (state === 'requested') kind = 'newRequest';
    else if (state === 'confirmed' && a.needsReassign) kind = 'reassign';
    else if (state === 'rescheduleNeeded' && (!a.offer || !(new Date(a.offer.expiresAt) > t))) kind = 'needsNewTime';
    else if (a.pendingChange && !(new Date(a.pendingChange.expiresAt) > t)) kind = 'carSizeWaiting';
    if (kind) items.push({ kind, booking: await adminView(j) });
  }
  for (const j of await invoicesNotSent()) {
    const view = await adminView(j);
    // Waiting since the service ended, not since the booking was made.
    const done = j.completedAt ? new Date(j.completedAt) : t;
    const waitingMinutes = Math.max(0, Math.round((t.getTime() - done.getTime()) / 60_000));
    items.push({ kind: 'invoiceNotSent', booking: { ...view, waitingMinutes, overdue: false }, whatsapp: await invoiceDraft(j) });
  }
  items.sort(
    (p, q) => Number(q.booking.overdue) - Number(p.booking.overdue) || q.booking.waitingMinutes - p.booking.waitingMinutes
  );
  return items;
};

export const bookingForAdmin = async (ref: string) => adminView(await jobByRef(ref));

/** App bookings on a day (all states), by start time. */
export const bookingsOn = async (day: string) => {
  if (!isDateKey(day)) throw new AdminError('Pick a day');
  const jobs = await Job.find({ source: 'app', date: day });
  jobs.sort((p, q) => p.app!.startMinute - q.app!.startMinute);
  const out = [];
  for (const j of jobs) out.push(await adminView(j));
  return out;
};

/** The next open times for a booking, to offer the customer (G2). */
export const nextFreeSlots = async (ref: string, count = 3) => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  const today = ist(now()).key;
  const from = j.date! < today ? today : j.date!;
  const out = [];
  for (let i = 0; i < s.bookingWindowDays && out.length < count; i++) {
    const open = (await slotsFor(s, addDays(from, i), Boolean(a.detailing), a.durationMinutes, j.id)).filter((x) => x.open);
    out.push(...open.slice(0, count - out.length));
  }
  return out;
};

/** A booking the team takes on the phone: same prices and capacity as the app. */
export const phoneBooking = async (
  x: { phone: string; name: string; confirmNow: boolean; workerId?: string } & BookingIn,
  by = 'admin'
) => {
  if (!/^[6-9]\d{9}$/.test(x.phone)) throw new AdminError('Enter a 10-digit mobile number');
  const c = await getCustomer(x.phone);
  if (x.name.trim().length >= 2 && !c.name) {
    c.name = x.name.trim();
    await c.save();
  }
  const { phone, name: _name, confirmNow, workerId, ...r } = x;
  const b = await createBooking(phone, r, { byAdmin: by });
  if (!confirmNow) return bookingForAdmin(b.ref);
  await confirm(b.ref, by, workerId);
  return bookingForAdmin(b.ref);
};
