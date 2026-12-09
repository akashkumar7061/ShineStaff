// The customer side of the app API (docs/API_CONTRACT.md sections 4–9):
// slots, quotes, bookings and what the customer can do after booking.
// Ported from the app's FakeApi, which is the reference implementation.

import { HydratedDocument } from 'mongoose';
import Job, { IJob } from '../../models/Job';
import { appSettings, IAppSettings } from '../models/AppSettings';
import { CAR_TYPES, CarType, CatalogPlan, CatalogService, ICatalogExtra, PerCar } from '../models/catalog';
import {
  AppAddress,
  AppCustomer,
  ClosedDay,
  Coupon,
  CouponUse,
  IPlanSubscription,
  PlanSubscription,
} from '../models/customer';
import { ApiCode, ApiError, invalid } from '../errors';
import { fitInfo, plan as planDay, readyAt } from '../rules/planner';
import {
  Bill,
  BillItem,
  couponAmount,
  couponWhyNot,
  DiscountRoom,
  gstOfInclusive,
  jobCost,
  maxDiscount,
} from '../rules/pricing';
import {
  addDays,
  clockLabel,
  hhmm,
  ist,
  istDate,
  isoIst,
  now,
  nowMinute,
  staffSlot,
  timeRangeLabel,
  todayKey,
  weekdayOf,
  addWorkingMinutes,
  dayLabel,
} from '../time';
import {
  AddressIn,
  addressLine,
  addressView,
  AppState,
  appState,
  Coverage,
  coverageFor,
  creditBalance,
  getCustomer,
  isObjectId,
  isUpcoming,
  JobDoc,
  logNote,
  newBookingRef,
  normText,
  queueMessage,
  randomCode,
  returnCredit,
  saveJob,
  setState,
  useCredit,
  addCredit,
  withDayLock,
} from './common';
import { loadDay, planSettings } from './day';
import { alertAdmins, alertWorker } from '../notify';
import { invoiceUrl, sameGstState } from '../invoice/invoice';

// ── Inputs ────────────────────────────────────────────────────────────────────

export interface Recipient {
  name: string;
  phone: string;
  notify: boolean;
  consentAt: string | null;
}

export interface BookingIn {
  clientRef?: string | null;
  expectedTotal?: number | null;
  serviceId: string;
  car: { type: CarType; model: string };
  extras: Record<string, number>;
  slot: { date: string; start: number };
  addressId?: string | null;
  address?: AddressIn | null;
  notes: string;
  recipient: Recipient | null;
  couponCode?: string | null;
  useCredit: boolean;
  planId?: string | null;
}

type PlanSub = HydratedDocument<IPlanSubscription>;

export interface Svc {
  serviceId: string;
  category: 'wash' | 'detailing';
  name: string;
  active: boolean;
  prices: PerCar;
  durationMinutes: PerCar;
  materialCost: number;
  extras: ICatalogExtra[];
}

export const settings = (): Promise<IAppSettings> => appSettings();

// ── Catalog ───────────────────────────────────────────────────────────────────

export const findService = async (id: string): Promise<Svc | null> =>
  (await CatalogService.findOne({ serviceId: id }).lean()) as Svc | null;

export const activeService = async (id: string): Promise<Svc> => {
  const s = await findService(id);
  if (!s || !s.active) throw invalid('serviceId', 'This service is not available.');
  return s;
};

export const checkExtras = (s: Svc, extras: Record<string, number>): void => {
  for (const [id, qty] of Object.entries(extras)) {
    const x = s.extras.find((e) => e.id === id);
    if (!x || !Number.isInteger(qty) || qty < 1 || qty > x.maxQty) {
      throw invalid('extras', 'One of the extras is not available.');
    }
  }
};

export const durationOf = (s: Svc, car: CarType, extras: Record<string, number>): number =>
  (s.durationMinutes[car] ?? 120) +
  Object.entries(extras).reduce((sum, [id, q]) => sum + (s.extras.find((e) => e.id === id)?.minutes ?? 0) * q, 0);

const materialsOf = (s: Svc, extras: Record<string, number>): number =>
  s.materialCost +
  Object.entries(extras).reduce((sum, [id, q]) => sum + (s.extras.find((e) => e.id === id)?.materialCost ?? 0) * q, 0);

export const extrasMap = (list: Array<{ id: string; qty: number }> | undefined): Record<string, number> =>
  Object.fromEntries((list ?? []).map((e) => [e.id, e.qty]));

// ── Days and slots ────────────────────────────────────────────────────────────

const closedReason = async (day: string): Promise<string | null> =>
  (await ClosedDay.findOne({ date: day }).lean())?.reason ?? null;

const inWindow = (s: IAppSettings, day: string): boolean => {
  const today = todayKey();
  return day >= today && day < addDays(today, s.bookingWindowDays);
};

export interface SlotOut {
  date: string;
  start: string;
  end: string;
  label: string;
  open: boolean;
}

const slotOut = (day: string, start: number, end: number, open = true): SlotOut => ({
  date: day,
  start: hhmm(start),
  end: hhmm(end),
  label: timeRangeLabel(start, end),
  open,
});

export const slotsFor = async (
  s: IAppSettings,
  day: string,
  detailing: boolean,
  duration: number,
  excludeJobId?: string
): Promise<SlotOut[]> => {
  if (!inWindow(s, day) || (await closedReason(day)) !== null) return [];
  const load = await loadDay(s, day, excludeJobId);
  const ps = planSettings(s);
  const earliest = day === todayKey() ? nowMinute() + s.minLeadMinutes : 0;
  const out: SlotOut[] = [];
  for (let t = s.firstArrival; t + duration <= s.close; t += s.slotStep) {
    const f = t >= earliest ? fitInfo(ps, load, t, duration, detailing) : { fits: false, paused: false };
    out.push(slotOut(day, t, readyAt(s, t, duration, f.paused), f.fits));
  }
  return out;
};

/** Open times on the same day first, then the next two days (max 6). */
export const alternatives = async (
  s: IAppSettings,
  day: string,
  detailing: boolean,
  duration: number,
  excludeJobId?: string
): Promise<SlotOut[]> => {
  const out: SlotOut[] = [];
  for (let i = 0; i < 3 && out.length < 6; i++) {
    const open = (await slotsFor(s, addDays(day, i), detailing, duration, excludeJobId)).filter((x) => x.open);
    out.push(...open.slice(0, 6 - out.length));
  }
  return out;
};

const slotTaken = async (s: IAppSettings, day: string, detailing: boolean, duration: number, excludeJobId?: string) =>
  new ApiError(ApiCode.slotTaken, 'That time was just taken.', {
    alternatives: await alternatives(s, day, detailing, duration, excludeJobId),
  });

export const availability = async (
  serviceId: string,
  car: CarType,
  extras: Record<string, number>,
  day: string
) => {
  const s = await settings();
  const svc = await activeService(serviceId);
  checkExtras(svc, extras);
  const duration = durationOf(svc, car, extras);
  return {
    date: day,
    durationMinutes: duration,
    slots: await slotsFor(s, day, svc.category === 'detailing', duration),
    closedReason: await closedReason(day),
  };
};

// ── Addresses on a booking ────────────────────────────────────────────────────

export type AddressSnapshot = ReturnType<typeof addressView>;

export const checkedAddress = (s: IAppSettings, a: AddressIn): AddressIn & { line: string; coverage: Coverage } => {
  if (!a.flat?.trim() || (a.area ?? '').trim().length < 3) {
    throw invalid('address', 'Please add the house number and area.');
  }
  return {
    ...a,
    line: addressLine(a),
    coverage: coverageFor(s, { lat: a.pin?.lat, lng: a.pin?.lng, pincode: a.pincode }),
  };
};

const addressFor = async (s: IAppSettings, phone: string, r: BookingIn): Promise<AddressSnapshot> => {
  if (r.addressId) {
    const a = isObjectId(r.addressId) ? await AppAddress.findOne({ _id: r.addressId, phone }) : null;
    if (!a) throw invalid('addressId', 'Address not found.');
    return addressView(a, a.id, a.isDefault);
  }
  if (r.address) return addressView(checkedAddress(s, r.address));
  throw invalid('address', 'Please add where the car is parked.');
};

// ── Jobs of a customer ────────────────────────────────────────────────────────

/** The jobs an app account sees: not those of a deleted account. */
const appJobs = (filter: Record<string, unknown>) =>
  Job.find({ source: 'app', 'app.accountDeletedAt': null, ...filter });

export const isFirstBooking = async (phone: string, excludeJobId?: string): Promise<boolean> => {
  // Counts a deleted account's bookings too: signing up again doesn't make
  // the number new for first-booking offers.
  const jobs = await Job.find({ source: 'app', 'app.phone': phone }).select('_id status workerId app').lean();
  return !jobs.some(
    (j) =>
      String(j._id) !== excludeJobId &&
      ['confirmed', 'onTheWay', 'inService', 'completed'].includes(appState(j))
  );
};

const sameCar = (a: { carType: string; carModel: string }, b: { type: string; model: string }) =>
  a.carType === b.type && a.carModel === b.model;

const sameHomeJob = async (phone: string, r: BookingIn, address: AddressSnapshot, excludeJobId?: string) => {
  const jobs = await appJobs({ date: r.slot.date, 'app.phone': phone }).lean();
  return jobs.find(
    (j) =>
      String(j._id) !== excludeJobId &&
      isUpcoming(appState(j)) &&
      normText(j.app!.address?.line) === normText(address.line) &&
      !sameCar(j.app!, r.car)
  );
};

const sameBuildingJob = async (day: string, address: AddressSnapshot, excludeJobId?: string) => {
  if (!address.building.trim()) return undefined;
  const jobs = await appJobs({ date: day }).lean();
  return jobs.find(
    (j) =>
      String(j._id) !== excludeJobId &&
      isUpcoming(appState(j)) &&
      normText(j.app!.address?.building) === normText(address.building) &&
      normText(j.app!.address?.area) === normText(address.area)
  );
};

// ── Plans (J5) ────────────────────────────────────────────────────────────────

const planJobs = (sub: PlanSub) => appJobs({ 'app.planSubId': sub._id }).sort({ _id: 1 });

/** Visits booked on the plan and not cancelled. */
const planVisits = async (sub: PlanSub, excludeJobId?: string): Promise<number> =>
  (await planJobs(sub).lean()).filter(
    (j) => String(j._id) !== excludeJobId && !['cancelled', 'unableToServe'].includes(appState(j))
  ).length;

export const planView = async (sub: PlanSub) => {
  const jobs = (await planJobs(sub).lean()).map((j) => appState(j));
  const used = jobs.filter((x) => x === 'completed' || x === 'missed').length;
  const booked = jobs.filter(isUpcoming).length;
  const cat = await CatalogPlan.findOne({ planId: sub.planId }).lean();
  const status = sub.cancelled
    ? 'cancelled'
    : !sub.paid
      ? 'pendingFirstVisit'
      : (sub.endsOn && sub.endsOn < todayKey()) || used >= sub.visitsTotal
        ? 'expired'
        : 'active';
  return {
    id: sub.id as string,
    planId: sub.planId,
    name: cat?.name ?? sub.planId,
    car: { type: sub.car.type, model: sub.car.model ?? '' },
    status,
    startsOn: sub.startsOn ?? null,
    endsOn: sub.endsOn ?? null,
    visitsTotal: sub.visitsTotal,
    visitsUsed: used,
    visitsBooked: booked,
    price: sub.price,
    paid: sub.paid,
    addressId: String(sub.addressId),
  };
};

const usablePlan = async (phone: string, planId: string, r: BookingIn): Promise<PlanSub> => {
  const sub = isObjectId(planId) ? await PlanSubscription.findOne({ _id: planId, phone }) : null;
  if (!sub) throw new ApiError(ApiCode.planNotUsable, 'Plan not found.');
  const v = await planView(sub);
  const cat = await CatalogPlan.findOne({ planId: sub.planId }).lean();
  if (v.status === 'expired' || v.status === 'cancelled' || !cat) {
    throw new ApiError(ApiCode.planNotUsable, 'This plan has ended.');
  }
  if (r.serviceId !== cat.serviceId) throw new ApiError(ApiCode.planNotUsable, 'This plan is for a different service.');
  if (r.car.type !== sub.car.type) throw new ApiError(ApiCode.planNotUsable, 'This plan is for a different car.');
  if ((await planVisits(sub)) >= sub.visitsTotal) {
    throw new ApiError(ApiCode.planNotUsable, 'All visits of this plan are booked.');
  }
  if (sub.endsOn && r.slot.date > sub.endsOn) {
    throw new ApiError(ApiCode.planNotUsable, 'This date is after your plan ends.');
  }
  return sub;
};

// ── The bill ──────────────────────────────────────────────────────────────────

export interface Priced {
  bill: Bill;
  duration: number;
  couponApplied: boolean;
  couponReason: string | null;
  credit: number;
}

/** The server-side bill. Coupon problems come back in couponReason, not as errors. */
export const price = async (
  s: IAppSettings,
  phone: string,
  r: BookingIn,
  svc: Svc,
  address: AddressSnapshot,
  opts: { excludeJobId?: string; plan?: PlanSub | null; excludedCreditUsed?: number } = {}
): Promise<Priced> => {
  const car = r.car.type;
  const duration = durationOf(svc, car, r.extras);
  const items: BillItem[] = [];
  const plan = opts.plan ?? null;
  if (plan && !plan.paid && (await planVisits(plan, opts.excludeJobId)) === 0) {
    const cat = await CatalogPlan.findOne({ planId: plan.planId }).lean();
    items.push({ kind: 'plan', name: `${cat?.name ?? 'Plan'} (${plan.visitsTotal} visits)`, qty: 1, amount: plan.price });
  } else {
    items.push({ kind: 'service', name: svc.name, qty: 1, amount: svc.prices[car] });
  }
  for (const [id, qty] of Object.entries(r.extras)) {
    const x = svc.extras.find((e) => e.id === id)!;
    items.push({ kind: 'extra', name: x.name, qty, amount: x.price * qty });
  }
  const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
  let room = new DiscountRoom(0);
  let capNote: string | null = null;
  let couponApplied = false;
  let couponReason: string | null = null;
  let credit = 0;

  if (plan && items[0].kind === 'service') {
    // Later plan visits: the service part is already paid for.
    room = new DiscountRoom(items[0].amount);
    room.add({ kind: 'plan', name: 'Plan visit', amount: items[0].amount });
  } else if (!plan) {
    const secondCar = await sameHomeJob(phone, r, address, opts.excludeJobId);
    const building = secondCar ? undefined : await sameBuildingJob(r.slot.date, address, opts.excludeJobId);
    const cost = jobCost(s, duration, materialsOf(svc, r.extras), !secondCar && !building);
    room = new DiscountRoom(maxDiscount(s, subtotal, cost));

    if (secondCar) room.add({ kind: 'auto', name: 'Second car, same visit', amount: s.secondCarOff });
    else if (building) room.add({ kind: 'auto', name: 'Same building, same day', amount: s.sameBuildingOff });

    const code = r.couponCode?.trim().toUpperCase();
    if (code) {
      const c = await Coupon.findOne({ code }).lean();
      if (!c) {
        couponReason = 'This code is not valid';
      } else {
        const others = { code, released: false, ...(opts.excludeJobId ? { jobId: { $ne: opts.excludeJobId } } : {}) };
        couponReason = couponWhyNot(c, {
          subtotal,
          car,
          category: svc.category,
          date: r.slot.date,
          weekday: weekdayOf(r.slot.date),
          firstBooking: await isFirstBooking(phone, opts.excludeJobId),
          usedBefore: Boolean(await CouponUse.exists({ ...others, phone })),
          usesLeft: c.maxUses == null || (await CouponUse.countDocuments(others)) < c.maxUses,
        });
        if (couponReason === null) {
          couponApplied = room.add({ kind: 'coupon', code: c.code, amount: couponAmount(c, subtotal) }) > 0;
          if (!couponApplied) couponReason = 'No discount is possible on this service';
        }
      }
    }
    if (r.useCredit) {
      const have = (await creditBalance(phone)) + (opts.excludedCreditUsed ?? 0);
      if (have > 0) credit = room.add({ kind: 'credit', amount: have });
    }
    if (room.capped) capNote = `Up to ₹${room.cap} off on this booking`;
  }

  const late = (await AppCustomer.findOne({ phone }).lean())?.lateFeeDue ?? 0;
  const total = Math.max(0, subtotal - room.discounts.reduce((sum, d) => sum + d.amount, 0)) + late;
  return {
    bill: {
      items,
      subtotal,
      discounts: room.discounts,
      lateCancelFee: late,
      total,
      gst: gstOfInclusive(total, s.gstRate, sameGstState(s.gstin, address.pincode)),
      discountCapNote: capNote,
      payAfterService: true,
    },
    duration,
    couponApplied,
    couponReason,
    credit,
  };
};

/** The BookingIn of an existing job (to price it again). */
export const requestOf = (j: IJob, over: Partial<BookingIn> = {}): BookingIn => {
  const a = j.app!;
  return {
    serviceId: a.serviceId,
    car: { type: a.carType, model: a.carModel },
    extras: extrasMap(a.extras),
    slot: { date: j.date!, start: a.startMinute },
    address: null,
    notes: a.notes,
    recipient: a.recipient ?? null,
    couponCode: a.couponCode ?? null,
    useCredit: a.creditUsed > 0,
    planId: a.planSubId ? String(a.planSubId) : null,
    ...over,
  };
};

const planOf = async (j: IJob): Promise<PlanSub | null> =>
  j.app?.planSubId ? await PlanSubscription.findById(j.app.planSubId) : null;

/** Recomputes an existing booking's bill (keeps its coupon and credit). */
export const repriceJob = async (s: IAppSettings, j: JobDoc): Promise<void> => {
  const a = j.app!;
  const svc = await findService(a.serviceId);
  if (!svc) return;
  const p = await price(s, a.phone, requestOf(j), svc, a.address, {
    excludeJobId: j.id,
    plan: await planOf(j),
    excludedCreditUsed: a.creditUsed,
  });
  if (p.credit !== a.creditUsed) {
    const diff = p.credit - a.creditUsed;
    if (diff > 0) a.creditUsed += await useCredit(a.phone, diff, a.ref);
    else {
      await addCredit(s, a.phone, -diff, 'returned', `Returned from ${a.ref}`, { bookingRef: a.ref });
      a.creditUsed = p.credit;
    }
  }
  a.bill = p.bill;
  j.price = p.bill.total;
};

// ── Booking view (contract Booking) ───────────────────────────────────────────

const statusNote = (j: IJob, state: AppState, s: IAppSettings): string => {
  const a = j.app!;
  const today = todayKey();
  switch (state) {
    case 'requested': {
      const by = ist(new Date(a.confirmBy ?? now()));
      const at = clockLabel(by.minute);
      const when = by.key === today ? `by ${at}` : by.key === addDays(today, 1) ? `by ${at} tomorrow` : `by ${at} on ${by.key}`;
      return `We'll confirm it ${when}. You'll get a WhatsApp message.`;
    }
    case 'confirmed':
      return `Expert arrives at ${clockLabel(a.startMinute)}${j.date === today ? ' today' : ''}.`;
    case 'onTheWay':
      return 'Your expert is on the way.';
    case 'inService':
      return `Your car is being cleaned. Ready by about ${clockLabel(readyAt(s, a.startMinute, a.durationMinutes, a.lunchPause))}.`;
    case 'rescheduleNeeded':
      return a.offer ? 'The team has offered another time.' : 'Please pick another time.';
    case 'completed':
      return 'Done. Thank you!';
    case 'missed':
      return "Our expert couldn't reach you or the car.";
    case 'cancelled':
      return 'Cancelled.';
    case 'unableToServe':
      return a.teamMessage ?? "We can't do this booking.";
  }
};

export const bookingView = async (j: IJob, s: IAppSettings, svcCache = new Map<string, Svc | null>()) => {
  const a = j.app!;
  if (!svcCache.has(a.serviceId)) svcCache.set(a.serviceId, await findService(a.serviceId));
  const svc = svcCache.get(a.serviceId);
  const state = appState(j);
  let plan: { id: string; visitNumber: number; visitsTotal: number } | null = null;
  if (a.planSubId) {
    const sub = await PlanSubscription.findById(a.planSubId).lean();
    const visits = await Job.find({ source: 'app', 'app.planSubId': a.planSubId }).select('_id').sort({ _id: 1 }).lean();
    if (sub) {
      plan = {
        id: String(sub._id),
        visitNumber: visits.findIndex((v) => String(v._id) === String((j as { _id: unknown })._id)) + 1,
        visitsTotal: sub.visitsTotal,
      };
    }
  }
  const changeable = !a.openRequest && ['requested', 'confirmed', 'rescheduleNeeded'].includes(state);
  const end = readyAt(s, a.startMinute, a.durationMinutes, a.lunchPause);
  const startsAt = istDate(j.date!, a.startMinute);
  const history = (j.timeline ?? [])
    .filter((t) => t.customerNote)
    .map((t) => ({ status: t.appStatus ?? state, at: isoIst(t.timestamp), note: t.customerNote ?? null }));
  return {
    ref: a.ref,
    createdAt: isoIst(j.timeline?.[0]?.timestamp ?? (j as unknown as { createdAt: Date }).createdAt),
    status: state,
    statusNote: statusNote(j, state, s),
    confirmBy: state === 'requested' ? isoIst(a.confirmBy ? new Date(a.confirmBy) : null) : null,
    service: { id: a.serviceId, name: svc?.name ?? j.title, category: svc?.category ?? 'wash' },
    car: { type: a.carType, model: a.carModel },
    extras: (a.extras ?? []).map((e) => {
      const x = svc?.extras.find((y) => y.id === e.id);
      const line = (a.bill?.items as BillItem[] | undefined)?.find((i) => i.kind === 'extra' && i.name === x?.name);
      return { id: e.id, name: x?.name ?? e.id, qty: e.qty, price: line?.amount ?? (x?.price ?? 0) * e.qty };
    }),
    slot: { ...slotOut(j.date!, a.startMinute, end) },
    durationMinutes: a.durationMinutes,
    address: a.address,
    coverage: a.coverage,
    notes: a.notes ?? '',
    recipient: a.recipient ?? null,
    bill: a.bill,
    plan,
    history,
    teamMessage: a.teamMessage ?? null,
    offer: a.offer ?? null,
    pendingChange: a.pendingChange ?? null,
    openRequest: a.openRequest ?? null,
    payment: {
      status: j.paymentStatus === 'received' ? 'paid' : 'pending',
      method: j.paymentMode === 'cash' ? 'cash' : j.paymentMode === 'upi_online' ? 'upi' : null,
      paidAt: j.paymentStatus === 'received' ? isoIst(j.completedAt ?? null) : null,
    },
    invoice: a.invoice ? { number: a.invoice.number, url: invoiceUrl(a.ref) } : null,
    canCancel: changeable,
    canChangeTime: changeable,
    cancelPolicy: isUpcoming(state)
      ? {
          freeUntil: isoIst(new Date(startsAt.getTime() - s.cancelFreeHours * 3_600_000)),
          feeAfter: isoIst(new Date(startsAt.getTime() - s.cancelFeeHours * 3_600_000)),
          fee: s.cancelFee,
        }
      : null,
  };
};
export type BookingView = Awaited<ReturnType<typeof bookingView>>;

// ── Quote and create ──────────────────────────────────────────────────────────

const prepare = async (s: IAppSettings, phone: string, r: BookingIn) => {
  const svc = await activeService(r.serviceId);
  checkExtras(svc, r.extras);
  const address = await addressFor(s, phone, r);
  const plan = r.planId ? await usablePlan(phone, r.planId, r) : null;
  return { svc, address, plan };
};

export const quote = async (phone: string, r: BookingIn) => {
  const s = await settings();
  await getCustomer(phone);
  const { svc, address, plan } = await prepare(s, phone, r);
  const p = await price(s, phone, r, svc, address, { plan });
  return {
    id: `Q-${randomCode(10)}`,
    bill: p.bill,
    durationMinutes: p.duration,
    coupon: { applied: p.couponApplied, reason: p.couponReason },
    expiresAt: isoIst(new Date(now().getTime() + 10 * 60_000)),
  };
};

const ownByClientRef = async (phone: string, clientRef: string | null | undefined): Promise<JobDoc | null> => {
  if (!clientRef) return null;
  const j = await Job.findOne({ clientRef });
  if (!j) return null;
  if (j.app?.phone !== phone) throw invalid('clientRef', 'Please try again.');
  return j;
};

const pendingRequests = async (phone: string) =>
  (await appJobs({ 'app.phone': phone }).lean()).filter((j) => appState(j) === 'requested');

/** Creates the request (contract 5 `POST /bookings`). */
export const createBooking = async (
  phone: string,
  r: BookingIn,
  /** byAdmin: a phone booking typed in by the team (no pending limit, no 2-hour lead, no alert). */
  opts: { planForPurchase?: PlanSub; byAdmin?: string } = {}
) => {
  const s = await settings();
  const existing = await ownByClientRef(phone, r.clientRef);
  if (existing) return bookingView(existing, s);
  const customer = await getCustomer(phone);

  const svc = await activeService(r.serviceId);
  checkExtras(svc, r.extras);
  const address = await addressFor(s, phone, r);
  if (address.coverage === 'notCovered') throw new ApiError(ApiCode.notCovered, "We don't serve this area yet.");
  const plan = opts.planForPurchase ?? (r.planId ? await usablePlan(phone, r.planId, r) : null);
  const pending = await pendingRequests(phone);
  if (!opts.byAdmin && pending.length >= s.pendingLimit) {
    throw new ApiError(ApiCode.pendingLimit, `You already have ${pending.length} bookings waiting for confirmation.`, {
      pending: pending.map((j) => j.app!.ref),
    });
  }

  const day = r.slot.date;
  const detailing = svc.category === 'detailing';
  const duration = durationOf(svc, r.car.type, r.extras);

  return withDayLock(day, async () => {
    const onGrid = (r.slot.start - s.firstArrival) % s.slotStep === 0;
    const earliest = day === todayKey() ? nowMinute() + (opts.byAdmin ? 0 : s.minLeadMinutes) : 0;
    const usable = inWindow(s, day) && (await closedReason(day)) === null && onGrid && r.slot.start >= earliest;
    const fit = usable
      ? fitInfo(planSettings(s), await loadDay(s, day), r.slot.start, duration, detailing)
      : { fits: false, paused: false };
    if (!fit.fits) throw await slotTaken(s, day, detailing, duration);

    const p = await price(s, phone, r, svc, address, { plan });
    if (r.couponCode?.trim() && !p.couponApplied) {
      throw new ApiError(ApiCode.couponInvalid, p.couponReason ?? 'This coupon can’t be used.', { reason: p.couponReason });
    }
    if (r.expectedTotal != null && r.expectedTotal !== p.bill.total) {
      throw new ApiError(ApiCode.priceChanged, 'The price has changed. Please check the new bill.', {
        quote: await quote(phone, r),
      });
    }

    const t = now();
    const ref = await newBookingRef();
    const end = readyAt(s, r.slot.start, duration, fit.paused);
    const job: JobDoc = new Job({
      title: svc.name,
      company: 'CleanCruisers',
      clientName: customer.name || 'App customer',
      clientPhone: phone,
      address: address.line,
      locationName: address.landmark ? `near ${address.landmark.replace(/^near\s+/i, '')}` : '',
      price: p.bill.total,
      date: day,
      timeSlot: staffSlot(r.slot.start, end),
      ...(address.pin ? { location: { lat: address.pin.lat, lng: address.pin.lng } } : {}),
      status: 'pending',
      serviceCategory: svc.category,
      estimatedDuration: `${duration} min`,
      landmark: address.landmark,
      pincode: address.pincode,
      notes: r.notes,
      source: 'app',
      visitId: ref,
      clientRef: r.clientRef ?? undefined,
      app: {
        ref,
        phone,
        serviceId: svc.serviceId,
        detailing,
        carType: r.car.type,
        carModel: r.car.model,
        extras: Object.entries(r.extras).map(([id, qty]) => ({ id, qty })),
        startMinute: r.slot.start,
        durationMinutes: duration,
        lunchPause: fit.paused,
        holdUntil: addWorkingMinutes(t, s.confirmWithinMinutes, s.open, s.close),
        confirmBy: addWorkingMinutes(t, s.confirmWithinMinutes, s.open, s.close),
        addressId: r.addressId && isObjectId(r.addressId) ? r.addressId : null,
        address,
        coverage: address.coverage ?? 'unverified',
        notes: r.notes,
        recipient: r.recipient,
        bill: p.bill,
        couponCode: null,
        creditUsed: 0,
        planSubId: plan?._id ?? null,
        needsReassign: false,
        unableToServe: false,
      },
    });
    logNote(job, opts.byAdmin ? 'Booked with the team on the phone' : 'Request sent', opts.byAdmin ?? 'app', 'requested');
    try {
      await job.save();
    } catch (e) {
      if ((e as { code?: number }).code === 11000 && r.clientRef) {
        const again = await ownByClientRef(phone, r.clientRef);
        if (again) return bookingView(again, s);
      }
      throw e;
    }

    const coupon = p.bill.discounts.find((d) => d.kind === 'coupon');
    if (coupon?.code) {
      job.app!.couponCode = coupon.code;
      await CouponUse.create({ code: coupon.code, phone, jobId: job._id });
    }
    if (p.credit > 0) job.app!.creditUsed = await useCredit(phone, p.credit, ref);
    await saveJob(job);

    // J3: the other car in the same building gets the same-building discount too.
    const auto = p.bill.discounts.find((d) => d.kind === 'auto');
    if (auto?.name === 'Same building, same day') {
      const other = await sameBuildingJob(day, address, job.id);
      const otherDoc = other ? await Job.findById(other._id) : null;
      if (otherDoc && !(otherDoc.app!.bill?.discounts ?? []).some((d: { kind: string }) => d.kind === 'auto')) {
        await repriceJob(s, otherDoc);
        await saveJob(otherDoc);
      }
    }
    if (!opts.byAdmin) alertAdmins({ type: 'APP_REQUEST', ref, message: `New app booking ${ref}: ${day} ${clockLabel(r.slot.start)}` });
    return bookingView(job, s);
  });
};

export const myBookings = async (phone: string, upcoming: boolean) => {
  const s = await settings();
  const jobs = (await appJobs({ 'app.phone': phone })).filter((j) => isUpcoming(appState(j)) === upcoming);
  const at = (j: IJob) => istDate(j.date!, j.app!.startMinute).getTime();
  jobs.sort((a, b) => (upcoming ? at(a) - at(b) : at(b) - at(a)));
  const cache = new Map<string, Svc | null>();
  const out: BookingView[] = [];
  for (const j of jobs) out.push(await bookingView(j, s, cache));
  return out;
};

export const ownJob = async (phone: string, ref: string): Promise<JobDoc> => {
  const j = await Job.findOne({ source: 'app', 'app.ref': ref });
  if (!j) throw new ApiError(ApiCode.notFound, 'Booking not found.');
  if (j.app!.phone !== phone) throw new ApiError(ApiCode.notYours, 'Booking not found.');
  if (j.app!.accountDeletedAt) throw new ApiError(ApiCode.notFound, 'Booking not found.');
  return j;
};

export const booking = async (phone: string, ref: string) => bookingView(await ownJob(phone, ref), await settings());

// ── After booking (contract section 6) ────────────────────────────────────────

const notAllowed = (j: IJob) =>
  new ApiError(ApiCode.changeNotAllowed, 'This booking can’t be changed now.', { status: appState(j) });

const feeIfCancelledNow = (s: IAppSettings, j: IJob): number => {
  const minutesLeft = (istDate(j.date!, j.app!.startMinute).getTime() - now().getTime()) / 60_000;
  return minutesLeft < s.cancelFeeHours * 60 ? s.cancelFee : 0;
};

export const releaseCoupon = async (j: IJob): Promise<void> => {
  const code = j.app?.couponCode;
  if (code) await CouponUse.updateMany({ code, jobId: (j as { _id: unknown })._id }, { $set: { released: true } });
};

/** Puts a job on [day] at [start] with [workerId] (or none). */
export const placeJob = (s: IAppSettings, j: JobDoc, day: string, start: number, paused: boolean, workerId: string | null): void => {
  const a = j.app!;
  j.date = day;
  a.startMinute = start;
  a.lunchPause = paused;
  j.timeSlot = staffSlot(start, readyAt(s, start, a.durationMinutes, paused));
  // A new worker (or a new day) gets ShineStaff's usual worker alert again.
  if (String(j.workerId ?? '') !== String(workerId ?? '') || j.isModified('date')) j.notificationSentAt = undefined;
  j.workerId = (workerId ?? undefined) as never;
};

export const cancel = async (phone: string, ref: string, reason: string | null) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  const a = j.app!;
  if (a.openRequest) throw notAllowed(j);
  const state = appState(j);
  if (state === 'requested' || state === 'rescheduleNeeded') {
    a.offer = null;
    await returnCredit(s, j);
    await releaseCoupon(j);
    j.cancelReason = reason ?? '';
    setState(j, 'cancelled', reason ? `Cancelled: ${reason}` : 'Cancelled');
  } else if (state === 'confirmed') {
    a.openRequest = { kind: 'cancel', reason, slot: null, at: isoIst(now()), fee: feeIfCancelledNow(s, j) };
    logNote(j, 'Cancellation requested');
    alertAdmins({ type: 'APP_CUSTOMER_REQUEST', ref: a.ref, message: `Customer wants to cancel ${a.ref}` });
  } else {
    throw notAllowed(j);
  }
  await saveJob(j);
  return bookingView(j, s);
};

export const changeTime = async (phone: string, ref: string, slot: { date: string; start: number }) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  const a = j.app!;
  if (a.openRequest || !['requested', 'confirmed', 'rescheduleNeeded'].includes(appState(j))) throw notAllowed(j);
  const open = (await slotsFor(s, slot.date, Boolean(a.detailing), a.durationMinutes, j.id)).some(
    (x) => x.start === hhmm(slot.start) && x.open
  );
  if (!open) throw await slotTaken(s, slot.date, Boolean(a.detailing), a.durationMinutes, j.id);
  a.openRequest = { kind: 'changeTime', reason: null, slot: { date: slot.date, start: hhmm(slot.start) }, at: isoIst(now()), fee: 0 };
  logNote(j, 'New time requested');
  alertAdmins({ type: 'APP_CUSTOMER_REQUEST', ref: a.ref, message: `Customer asked to move ${a.ref} to ${slot.date} ${clockLabel(slot.start)}` });
  await saveJob(j);
  return bookingView(j, s);
};

export const acceptOffer = async (phone: string, ref: string) => {
  const s = await settings();
  const j0 = await ownJob(phone, ref);
  const o = j0.app!.offer;
  if (!o || appState(j0) !== 'rescheduleNeeded') throw notAllowed(j0);
  if (!(new Date(o.expiresAt) > now())) {
    throw new ApiError(ApiCode.offerExpired, 'This offer has expired. Please pick another time.');
  }
  const day: string = o.slot.date;
  return withDayLock(day, async () => {
    const j = await ownJob(phone, ref);
    const a = j.app!;
    const start = Number(o.slot.start.slice(0, 2)) * 60 + Number(o.slot.start.slice(3, 5));
    // The offer itself holds the time, so plan without it.
    const placed = planDay(planSettings(s), await loadDay(s, day, j.id), {
      ref: a.ref,
      start,
      duration: a.durationMinutes,
      detailing: Boolean(a.detailing),
    });
    if (!placed) throw await slotTaken(s, day, Boolean(a.detailing), a.durationMinutes, j.id);
    placeJob(s, j, day, start, placed.paused.has(a.ref), placed.worker.get(a.ref)!);
    a.needsReassign = false;
    a.offer = null;
    a.openRequest = null;
    setState(j, 'confirmed', 'New time accepted');
    await saveJob(j);
    await queueMessage(phone, 'booking_confirmed', [a.ref, dayLabel(day), clockLabel(start), a.bill.total], j._id);
    alertAdmins({ type: 'APP_OFFER_ANSWER', ref: a.ref, message: `Customer took the offered time for ${a.ref}` });
    return bookingView(j, s);
  });
};

export const declineOffer = async (phone: string, ref: string) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  if (!j.app!.offer) throw notAllowed(j);
  j.app!.offer = null;
  logNote(j, 'Offered time declined', 'app', 'rescheduleNeeded');
  alertAdmins({ type: 'APP_OFFER_ANSWER', ref, message: `Customer declined the offered time for ${ref}` });
  // Still needs another time: keep it as 'pick another time'.
  j.status = 'pending_reschedule';
  await saveJob(j);
  return bookingView(j, s);
};

export const keepAsPlanned = async (phone: string, ref: string) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  const a = j.app!;
  if (a.offer?.reason !== 'rain' || a.openRequest) throw notAllowed(j);
  a.openRequest = { kind: 'keepAsPlanned', reason: 'Covered parking', slot: null, at: isoIst(now()), fee: 0 };
  logNote(j, 'Asked to keep the wash: covered parking');
  alertAdmins({ type: 'APP_OFFER_ANSWER', ref: a.ref, message: `Covered parking: keep the wash for ${a.ref}?` });
  await saveJob(j);
  return bookingView(j, s);
};

const openChange = async (j: JobDoc, id: string) => {
  const c = j.app!.pendingChange;
  if (!c || c.id !== id) throw notAllowed(j);
  if (!(new Date(c.expiresAt) > now())) {
    j.app!.pendingChange = null;
    await saveJob(j);
    throw new ApiError(ApiCode.offerExpired, 'This change has expired.');
  }
  return c;
};

export const acceptChange = async (phone: string, ref: string, changeId: string) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  const c = await openChange(j, changeId);
  const a = j.app!;
  a.carType = c.to;
  a.bill = c.newBill;
  a.durationMinutes = c.newDurationMinutes;
  a.pendingChange = null;
  j.price = c.newBill.total;
  j.timeSlot = staffSlot(a.startMinute, readyAt(s, a.startMinute, a.durationMinutes, a.lunchPause));
  j.estimatedDuration = `${a.durationMinutes} min`;
  logNote(j, 'New car size accepted');
  await saveJob(j);
  alertWorker(j.workerId ? String(j.workerId) : null, `${a.ref}: customer accepted the new car size (₹${c.newBill.total}). You can start.`, j.id);
  return bookingView(j, s);
};

export const rejectChange = async (phone: string, ref: string, changeId: string) => {
  const s = await settings();
  const j = await ownJob(phone, ref);
  await openChange(j, changeId);
  j.app!.pendingChange = null;
  await returnCredit(s, j);
  await releaseCoupon(j);
  setState(j, 'cancelled', 'Cancelled: car size didn’t match, no fee');
  const worker = j.workerId ? String(j.workerId) : null;
  await saveJob(j);
  alertWorker(worker, `${ref}: customer said no to the new car size. Booking cancelled, no work needed.`, j.id);
  alertAdmins({ type: 'APP_CUSTOMER_REQUEST', ref, message: `${ref}: customer refused the new car size; booking cancelled` });
  return bookingView(j, s);
};

export const invoice = async (phone: string, ref: string) => {
  const j = await ownJob(phone, ref);
  if (!j.app!.invoice) throw new ApiError(ApiCode.notFound, 'The bill is ready after the service.');
  return { number: j.app!.invoice.number, url: invoiceUrl(ref) };
};

// ── Plans ─────────────────────────────────────────────────────────────────────

export const myPlans = async (phone: string) => {
  const subs = await PlanSubscription.find({ phone }).sort({ _id: 1 });
  const out = [];
  for (const p of subs) out.push(await planView(p));
  return out;
};

export const buyPlan = async (
  phone: string,
  x: { clientRef: string; planId: string; car: { type: CarType; model: string }; addressId: string; firstVisit: { date: string; start: number } }
) => {
  const s = await settings();
  const existing = await ownByClientRef(phone, x.clientRef);
  if (existing?.app?.planSubId) {
    const sub = await PlanSubscription.findById(existing.app.planSubId);
    if (sub) return { plan: await planView(sub), booking: await bookingView(existing, s) };
  }
  const cat = await CatalogPlan.findOne({ planId: x.planId, active: true }).lean();
  if (!cat) throw invalid('planId', 'Plan not found.');
  const address = isObjectId(x.addressId) ? await AppAddress.findOne({ _id: x.addressId, phone }) : null;
  if (!address) throw invalid('addressId', 'Address not found.');
  if (cat.onlyInAreas && !s.planPincodes.includes(address.pincode)) {
    throw new ApiError(ApiCode.notCovered, 'This plan is not available in your area yet.');
  }
  const sub = await PlanSubscription.create({
    planId: cat.planId,
    phone,
    car: x.car,
    price: cat.prices[x.car.type],
    visitsTotal: cat.visits,
    days: cat.days,
    addressId: address._id,
  });
  try {
    const b = await createBooking(
      phone,
      {
        clientRef: x.clientRef,
        serviceId: cat.serviceId,
        car: x.car,
        extras: {},
        slot: x.firstVisit,
        addressId: x.addressId,
        notes: '',
        recipient: null,
        useCredit: false,
        planId: sub.id,
      },
      { planForPurchase: sub }
    );
    return { plan: await planView(sub), booking: b };
  } catch (e) {
    await PlanSubscription.deleteOne({ _id: sub._id });
    throw e;
  }
};

export { CAR_TYPES };
