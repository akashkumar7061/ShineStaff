// What the admin and the worker do to customer-app bookings (parity spec G,
// H). S3 and S4 put these behind ShineStaff's admin and worker screens; the
// rules live here so every screen gives the same result. Ported from the
// app's FakeApi `admin…` methods.
//
// Errors are AdminError (shown in ShineStaff, never to customers).

import mongoose from 'mongoose';
import Job, { IJob } from '../../models/Job';
import Leave from '../../models/Leave';
import { AppSettings } from '../models/AppSettings';
import { CarType } from '../models/catalog';
import { AppCustomer, ClosedDay, PlanSubscription } from '../models/customer';
import { AdminError } from '../errors';
import { CAR_NAMES } from '../rules/pricing';
import { interval, overlaps, plan as planDay } from '../rules/planner';
import { addDays, clockLabel, hhmm, isDateKey, istDate, isoIst, now, timeRangeLabel } from '../time';
import {
  addCredit,
  appState,
  isUpcoming,
  JobDoc,
  logNote,
  queueMessage,
  randomCode,
  returnCredit,
  saveJob,
  setState,
  withDayLock,
} from './common';
import { loadDay, planSettings } from './day';
import {
  bookingView,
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

/** The worker the planner would give the job, without saving anything. */
export const suggestWorker = async (ref: string): Promise<string | null> => {
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  const placed = planDay(planSettings(s), await loadDay(s, j.date!, j.id), {
    ref: a.ref,
    start: a.startMinute,
    duration: a.durationMinutes,
    detailing: Boolean(a.detailing),
  });
  return placed?.worker.get(a.ref) ?? null;
};

/** One-tap Confirm (H2): assigns a worker, confirms, queues the WhatsApp. */
export const confirm = async (ref: string, by = 'admin') => {
  const s = await settings();
  const j0 = await jobByRef(ref);
  return withDayLock(j0.date!, async () => {
    const j = await jobByRef(ref);
    const a = j.app!;
    const state = appState(j);
    const reassign = state === 'confirmed' && a.needsReassign;
    if (state !== 'requested' && !reassign) throw wrongState(j);
    const placed = planDay(planSettings(s), await loadDay(s, j.date!, j.id), {
      ref: a.ref,
      start: a.startMinute,
      duration: a.durationMinutes,
      detailing: Boolean(a.detailing),
    });
    if (!placed) throw new AdminError(`No worker is free for ${ref}`);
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
      await queueMessage(
        a.phone,
        'booking_confirmed',
        `Your CleanCruisers booking ${a.ref} is confirmed for ${j.date}, expert arrives at ${clockLabel(a.startMinute)}. ` +
          `Estimated bill ₹${a.bill.total}, pay after the service.`,
        j._id
      );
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
  await queueMessage(a.phone, 'time_offered', `New time offered for ${a.ref}: ${slot.date} ${clockLabel(slot.start)}`, j._id);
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
  return offerTime(ref, slot, 'rain', 'Rain expected. Is your car in covered parking?', by);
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
  const s = await settings();
  const j = await jobByRef(ref);
  const a = j.app!;
  if (appState(j) !== 'inService') throw wrongState(j);
  const firstDone = !(await Job.exists({ source: 'app', 'app.phone': a.phone, status: 'completed', _id: { $ne: j._id } }));
  setState(j, 'completed', 'Completed', by);
  j.completedAt = now();
  j.paymentStatus = 'received';
  j.paymentMode = method === 'upi' ? 'upi_online' : 'cash';
  const number = await nextInvoiceNumber();
  // The PDF is served from this path once S5 adds the invoice generator.
  a.invoice = { number, url: `${process.env.PUBLIC_BASE_URL ?? ''}/api/app/v1/bookings/${a.ref}/invoice.pdf` };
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
      await addCredit(s, c.referredBy, s.referralReward, 'referral', 'A friend joined with your code');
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
  await queueMessage(a.phone, 'invoice', `Thank you! GST invoice ${number} for ${a.ref}. You earned ₹${cashback} CleanCredit.`, j._id);
  return bookingView(j, s);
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
    `Our expert could not reach you for ${a.ref}.${fee > 0 ? ` A ₹${fee} fee will be added to your next booking.` : ''}`,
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
export const declineRequest = async (ref: string, message: string, by = 'admin') => {
  const s = await settings();
  const j = await jobByRef(ref);
  if (!j.app!.openRequest) throw new AdminError(`No open request on ${ref}`);
  j.app!.openRequest = null;
  j.app!.teamMessage = message;
  logNote(j, message, by);
  await saveJob(j);
  return bookingView(j, s);
};

/**
 * Worker sick or vehicle broken (G4, H8): records a day of leave and marks
 * their app jobs that day for a new worker. Customers keep seeing Confirmed.
 */
export const workerUnavailable = async (workerId: string, day: string, reason = 'Unavailable (marked by admin)') => {
  if (!mongoose.isValidObjectId(workerId) || !isDateKey(day)) throw new AdminError('Pick a worker and a day');
  await Leave.create({ workerId, startDate: istDate(day), endDate: istDate(day), reason, status: 'approved' });
  const moved: string[] = [];
  const jobs = await Job.find({ source: 'app', workerId, date: day });
  for (const j of jobs) {
    if (!isUpcoming(appState(j))) continue;
    j.workerId = undefined as never;
    j.app!.needsReassign = true;
    j.timeline = [...(j.timeline ?? []), { status: j.status, timestamp: now(), remarks: 'Worker unavailable: needs a new worker', updatedBy: 'admin' }];
    await saveJob(j);
    moved.push(j.app!.ref);
  }
  return moved;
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
