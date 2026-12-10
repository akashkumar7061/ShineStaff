// Shared pieces of the customer-app rules: the customer-facing booking state
// of a ShineStaff Job, the day lock, customers, addresses, coverage,
// CleanCredit and the WhatsApp queue.

import crypto from 'crypto';
import { HydratedDocument, Types } from 'mongoose';
import Job, { IJob } from '../../models/Job';
import { IAppSettings } from '../models/AppSettings';
import {
  AppAddress,
  AppCustomer,
  AppMessage,
  CreditEntry,
  DayLock,
  IAppAddress,
  IAppCustomer,
  ICreditEntry,
} from '../models/customer';
import { ApiCode, ApiError } from '../errors';
import { addDays, clockLabel, dayLabel, ist, isoIst, now, todayKey } from '../time';
import { CAR_NAMES } from '../rules/pricing';
import { renderTemplate, TemplateKey } from '../whatsapp/templates';

export type JobDoc = HydratedDocument<IJob>;

// ── Booking state ─────────────────────────────────────────────────────────────

export const APP_STATES = [
  'requested',
  'confirmed',
  'onTheWay',
  'inService',
  'rescheduleNeeded',
  'completed',
  'missed',
  'cancelled',
  'unableToServe',
] as const;
export type AppState = (typeof APP_STATES)[number];

export const UPCOMING: AppState[] = ['requested', 'confirmed', 'onTheWay', 'inService', 'rescheduleNeeded'];
export const isUpcoming = (s: AppState): boolean => UPCOMING.includes(s);

/**
 * What the customer sees for a job (contract status table). Read from the
 * ShineStaff job itself, so changes made in the existing admin or worker
 * screens show up in the app too.
 */
export interface StateOf {
  status?: string;
  workerId?: unknown;
  app?: { unableToServe?: boolean; offer?: unknown; needsReassign?: boolean } | null;
}

export const appState = (j: StateOf): AppState => {
  const a = j.app;
  if (a?.unableToServe) return 'unableToServe';
  switch (j.status) {
    case 'completed':
      return 'completed';
    case 'missed':
      return 'missed';
    case 'cancelled':
    case 'rejected':
      return 'cancelled';
    case 'started':
      return 'inService';
    case 'on_the_way':
      return 'onTheWay';
    case 'postponed':
    case 'pending_reschedule':
      return 'rescheduleNeeded';
  }
  if (a?.offer) return 'rescheduleNeeded';
  if (j.workerId || a?.needsReassign) return 'confirmed';
  return 'requested';
};

const STAFF_STATUS: Record<AppState, IJob['status']> = {
  requested: 'pending',
  confirmed: 'pending', // assigned; the worker can't reject (H8)
  onTheWay: 'on_the_way',
  inService: 'started',
  rescheduleNeeded: 'pending_reschedule',
  completed: 'completed',
  missed: 'missed',
  cancelled: 'cancelled',
  unableToServe: 'cancelled',
};

/** Moves a job to [state] and adds a history line the customer sees. */
export const setState = (j: JobDoc, state: AppState, note: string, by = 'app'): void => {
  const from = appState(j);
  if (state !== from || STAFF_STATUS[state] !== j.status) {
    // Keep a worker's own 'accepted' while the job stays confirmed.
    if (!(state === 'confirmed' && j.status === 'accepted' && from === 'confirmed')) j.status = STAFF_STATUS[state];
  }
  if (j.app) j.app.unableToServe = state === 'unableToServe';
  logNote(j, note, by, state);
};

/** Adds a history line without changing the state. */
export const logNote = (j: JobDoc, note: string, by = 'app', state?: AppState): void => {
  j.timeline = [
    ...(j.timeline ?? []),
    { status: j.status, timestamp: now(), remarks: note, updatedBy: by, customerNote: note, appStatus: state ?? appState(j) },
  ];
};

export const saveJob = async (j: JobDoc): Promise<void> => {
  j.markModified('app');
  await j.save();
};

// ── Day lock ──────────────────────────────────────────────────────────────────
// Booking, confirming and moving a job re-plan that day's workers. The lock
// makes those one at a time per day, so two customers can't both take the
// last opening (works without MongoDB transactions).

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const withDayLock = async <T>(day: string, fn: () => Promise<T>): Promise<T> => {
  const token = crypto.randomBytes(8).toString('hex');
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      const got = await DayLock.findOneAndUpdate(
        { date: day, $or: [{ holder: null }, { until: { $lt: new Date() } }] },
        { $set: { holder: token, until: new Date(Date.now() + 20_000) } },
        { upsert: true, new: true }
      );
      if (got?.holder === token) break;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
    }
    if (Date.now() > deadline) throw new ApiError(ApiCode.unavailable, 'We are busy right now. Please try again.');
    await sleep(30 + Math.random() * 70);
  }
  try {
    return await fn();
  } finally {
    await DayLock.updateOne({ date: day, holder: token }, { $set: { holder: null, until: null } });
  }
};

// ── Ids ───────────────────────────────────────────────────────────────────────

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randomCode = (n: number): string => {
  const bytes = crypto.randomBytes(n);
  return Array.from(bytes, (b) => REF_CHARS[b % REF_CHARS.length]).join('');
};

export const newBookingRef = async (): Promise<string> => {
  for (;;) {
    const ref = `CC-${randomCode(8)}`;
    if (!(await Job.exists({ 'app.ref': ref }))) return ref;
  }
};

export const isObjectId = (s: unknown): s is string => typeof s === 'string' && Types.ObjectId.isValid(s) && /^[a-f0-9]{24}$/i.test(s);

// ── Customers ─────────────────────────────────────────────────────────────────

export const getCustomer = async (phone: string, firebaseUid?: string): Promise<HydratedDocument<IAppCustomer>> => {
  const found = await AppCustomer.findOne({ phone });
  if (found) {
    if (firebaseUid && found.firebaseUid !== firebaseUid) {
      found.firebaseUid = firebaseUid;
      await found.save();
    }
    return found;
  }
  for (let i = 0; i < 5; i++) {
    try {
      return await AppCustomer.create({ phone, firebaseUid, referralCode: randomCode(7) });
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
      const again = await AppCustomer.findOne({ phone });
      if (again) return again; // created by a parallel call
    }
  }
  throw new ApiError(ApiCode.unavailable, 'Please try again.');
};

// ── Addresses and coverage ────────────────────────────────────────────────────

export type Coverage = 'covered' | 'notCovered' | 'unverified';

/** Rough Delhi NCR box for pins without a pincode. */
const inNcrBox = (lat: number, lng: number) => lat >= 28.35 && lat <= 28.9 && lng >= 76.85 && lng <= 77.45;

export const coverageFor = (
  s: Pick<IAppSettings, 'coveredPincodePrefixes'>,
  x: { lat?: number | null; lng?: number | null; pincode?: string | null }
): Coverage => {
  const pin = (x.pincode ?? '').trim();
  if (pin.length === 6) return s.coveredPincodePrefixes.some((p) => pin.startsWith(p)) ? 'covered' : 'notCovered';
  if (typeof x.lat === 'number' && typeof x.lng === 'number') return inNcrBox(x.lat, x.lng) ? 'covered' : 'notCovered';
  return 'unverified';
};

export interface AddressIn {
  label: 'home' | 'work' | 'other';
  flat: string;
  building: string;
  area: string;
  landmark: string;
  pincode: string;
  parking: string | null;
  pin: { lat: number; lng: number; source: 'gps' | 'pasted' } | null;
}

export const addressLine = (a: Pick<AddressIn, 'flat' | 'building' | 'area' | 'landmark'>): string => {
  const parts = [a.flat, a.building, a.area].map((x) => (x ?? '').trim()).filter((x) => x.length > 0).join(', ');
  const lm = (a.landmark ?? '').trim().replace(/^near\s+/i, '');
  return lm ? `${parts}, near ${lm}` : parts;
};

/** The contract Address (with id, isDefault and coverage for saved ones). */
export const addressView = (a: IAppAddress | (AddressIn & { line: string; coverage?: Coverage }), id?: string, isDefault?: boolean) => ({
  ...(id ? { id } : {}),
  label: a.label,
  flat: a.flat,
  building: a.building ?? '',
  area: a.area,
  landmark: a.landmark ?? '',
  pincode: a.pincode ?? '',
  parking: a.parking ?? null,
  pin: a.pin ? { lat: a.pin.lat, lng: a.pin.lng, source: a.pin.source } : null,
  line: a.line,
  isDefault: isDefault ?? false,
  ...(a.coverage ? { coverage: a.coverage } : {}),
});

export const savedAddressView = (a: HydratedDocument<IAppAddress>) => addressView(a, a.id, a.isDefault);

export const normText = (s: string | undefined | null): string => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// ── CleanCredit (J4) ──────────────────────────────────────────────────────────

/** Turns credit past its date into 'expired' rows. Safe to run in parallel. */
export const expireCredit = async (phone: string): Promise<void> => {
  const today = todayKey();
  const old = await CreditEntry.find({ phone, remaining: { $gt: 0 }, expiresOn: { $lt: today } });
  for (const lot of old) {
    const before = await CreditEntry.findOneAndUpdate(
      { _id: lot._id, remaining: { $gt: 0 } },
      { $set: { remaining: 0 } },
      { new: false }
    );
    if (before && before.remaining > 0) {
      await CreditEntry.create({ phone, amount: -before.remaining, kind: 'expired', note: 'Credit expired', remaining: 0 });
    }
  }
};

export const creditLots = async (phone: string): Promise<HydratedDocument<ICreditEntry>[]> => {
  await expireCredit(phone);
  return CreditEntry.find({ phone, remaining: { $gt: 0 } }).sort({ expiresOn: 1, _id: 1 });
};

export const creditBalance = async (phone: string): Promise<number> =>
  (await creditLots(phone)).reduce((s, l) => s + l.remaining, 0);

export const addCredit = async (
  s: Pick<IAppSettings, 'creditExpiryDays'>,
  phone: string,
  amount: number,
  kind: 'cashback' | 'referral' | 'rain' | 'goodwill' | 'returned',
  note: string,
  extra: { bookingRef?: string; createdBy?: string } = {}
): Promise<void> => {
  if (amount <= 0) return;
  await CreditEntry.create({
    phone,
    amount,
    kind,
    note,
    expiresOn: addDays(todayKey(), s.creditExpiryDays),
    remaining: amount,
    ...extra,
  });
};

/** Takes [amount] from the oldest credit first. Returns what was taken. */
export const useCredit = async (phone: string, amount: number, ref: string): Promise<number> => {
  if (amount <= 0) return 0;
  let left = amount;
  for (const lot of await creditLots(phone)) {
    while (left > 0) {
      const fresh = await CreditEntry.findById(lot._id);
      const take = Math.min(left, fresh?.remaining ?? 0);
      if (take <= 0) break;
      const r = await CreditEntry.updateOne({ _id: lot._id, remaining: { $gte: take } }, { $inc: { remaining: -take } });
      if (r.modifiedCount === 1) {
        left -= take;
        break;
      }
    }
    if (left === 0) break;
  }
  const taken = amount - left;
  if (taken > 0) await CreditEntry.create({ phone, amount: -taken, kind: 'used', note: `Used on ${ref}`, bookingRef: ref, remaining: 0 });
  return taken;
};

export const returnCredit = async (s: Pick<IAppSettings, 'creditExpiryDays'>, j: JobDoc): Promise<void> => {
  const a = j.app!;
  if (a.creditUsed <= 0) return;
  await addCredit(s, a.phone, a.creditUsed, 'returned', `Returned from ${a.ref}`, { bookingRef: a.ref });
  a.creditUsed = 0;
};

export const walletEntryView = (e: HydratedDocument<ICreditEntry>) => ({
  id: e.id as string,
  amount: e.amount,
  kind: e.kind,
  note: e.note,
  at: isoIst((e as unknown as { createdAt: Date }).createdAt),
  expiresOn: e.expiresOn ?? null,
  bookingRef: e.bookingRef ?? null,
});

// ── WhatsApp queue ────────────────────────────────────────────────────────────

/** Queues a WhatsApp template message; the sender (../whatsapp/sender.ts) delivers it. */
/**
 * The booking_confirmed message's values: service, car, day, start time,
 * short address, estimated bill, booking ID.
 */
export const confirmedParams = (j: IJob, day: string, start: number): Array<string | number> => {
  const a = j.app!;
  const car = [CAR_NAMES[a.carType] ?? a.carType, a.carModel].filter(Boolean).join(' ');
  const ad = (a.address ?? {}) as { flat?: string; building?: string; area?: string; line?: string };
  const place = [ad.flat, ad.building, ad.area].map((x) => (x ?? '').trim()).filter(Boolean).join(', ') || ad.line || '';
  // WhatsApp template values can't hold line breaks or long runs of spaces.
  const one = (x: string) => x.replace(/\s+/g, ' ').trim();
  return [one(j.title || a.serviceId), one(car), dayLabel(day), clockLabel(start), one(place), a.bill.total, a.ref];
};

export const queueMessage = async (
  phone: string,
  template: TemplateKey,
  params: Array<string | number>,
  jobId?: Types.ObjectId
): Promise<void> => {
  const p = params.map(String);
  await AppMessage.create({ phone, template, params: p, text: renderTemplate(template, p), jobId });
};

export { ist };
