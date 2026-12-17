// Customer-app accounts and what belongs to them: saved addresses,
// CleanCredit, coupon uses and monthly plans (contract sections 4, 7, 8;
// parity spec I and J). A customer is identified by the phone number their
// Firebase login verified.

import mongoose, { Schema, Document, Types } from 'mongoose';
import { CAR_TYPES, CarType } from './catalog';
import { now } from '../time';

// Timestamps follow the app clock (tests set it; in production it is the real time).
const stamps = { timestamps: { currentTime: () => now() } };

// ── Customer ──────────────────────────────────────────────────────────────────

export interface IAppCustomer extends Document {
  phone: string; // 10 digits, from the verified login
  firebaseUid?: string;
  name: string;
  car?: { type: CarType; model: string };
  referralCode: string;
  referredBy?: string; // phone of the customer whose code was used
  referralRewarded: boolean;
  lateFeeDue: number; // ₹ added to the next bill (late cancel, repeat no-show)
  noShows: number;
}

const AppCustomerSchema = new Schema<IAppCustomer>(
  {
    phone: { type: String, required: true, unique: true, match: /^[6-9]\d{9}$/ },
    firebaseUid: { type: String, index: true, sparse: true },
    name: { type: String, default: '', trim: true },
    car: {
      type: { type: String, enum: CAR_TYPES },
      model: { type: String, default: '' },
    },
    referralCode: { type: String, required: true, unique: true },
    referredBy: { type: String, default: undefined },
    referralRewarded: { type: Boolean, default: false },
    lateFeeDue: { type: Number, default: 0, min: 0 },
    noShows: { type: Number, default: 0, min: 0 },
  },
  stamps
);

export const AppCustomer = mongoose.model<IAppCustomer>('AppCustomer', AppCustomerSchema);

// ── Saved address ─────────────────────────────────────────────────────────────

export interface IAppAddress extends Document {
  phone: string;
  label: 'home' | 'work' | 'other';
  flat: string;
  building: string;
  area: string;
  landmark: string;
  pincode: string;
  parking?: string | null;
  pin?: { lat: number; lng: number; source: 'gps' | 'pasted' } | null;
  line: string; // server-built
  isDefault: boolean;
  coverage: 'covered' | 'notCovered' | 'unverified';
}

const AppAddressSchema = new Schema<IAppAddress>(
  {
    phone: { type: String, required: true, index: true },
    label: { type: String, enum: ['home', 'work', 'other'], default: 'home' },
    flat: { type: String, required: true, trim: true },
    building: { type: String, default: '', trim: true },
    area: { type: String, required: true, trim: true, minlength: 3 },
    landmark: { type: String, default: '', trim: true },
    pincode: { type: String, default: '', trim: true },
    parking: { type: String, default: null },
    pin: {
      type: new Schema(
        { lat: Number, lng: Number, source: { type: String, enum: ['gps', 'pasted'] } },
        { _id: false }
      ),
      default: null,
    },
    line: { type: String, default: '' },
    isDefault: { type: Boolean, default: false },
    coverage: { type: String, enum: ['covered', 'notCovered', 'unverified'], default: 'unverified' },
  },
  stamps
);

export const AppAddress = mongoose.model<IAppAddress>('AppAddress', AppAddressSchema);

// ── CleanCredit ledger ────────────────────────────────────────────────────────
// One row per credit or debit. Earned rows keep `remaining` so the oldest
// credit is used first and what is left expires on `expiresOn` (J4).

export const CREDIT_KINDS = ['cashback', 'referral', 'rain', 'goodwill', 'used', 'returned', 'expired'] as const;

export interface ICreditEntry extends Document {
  phone: string;
  amount: number; // + earned, − used/expired
  kind: (typeof CREDIT_KINDS)[number];
  note: string;
  expiresOn?: string; // YYYY-MM-DD, earned rows only
  remaining: number; // earned rows: what is still usable
  bookingRef?: string;
  createdBy?: string; // admin for goodwill
}

const CreditEntrySchema = new Schema<ICreditEntry>(
  {
    phone: { type: String, required: true, index: true },
    amount: { type: Number, required: true },
    kind: { type: String, enum: CREDIT_KINDS, required: true },
    note: { type: String, default: '' },
    expiresOn: { type: String },
    remaining: { type: Number, default: 0, min: 0 },
    bookingRef: { type: String },
    createdBy: { type: String },
  },
  stamps
);

export const CreditEntry = mongoose.model<ICreditEntry>('AppCreditEntry', CreditEntrySchema);

// ── Coupons ───────────────────────────────────────────────────────────────────

export interface ICoupon extends Document {
  code: string;
  title: string;
  flatOff: number;
  percentOff: number;
  minBill: number;
  firstBookingOnly: boolean;
  weekdaysOnly: boolean;
  cars?: CarType[] | null;
  categories?: string[] | null;
  startsOn?: string | null; // YYYY-MM-DD
  endsOn?: string | null;
  maxUses?: number | null; // across everyone
  active: boolean;
}

const CouponSchema = new Schema<ICoupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: { type: String, required: true },
    flatOff: { type: Number, default: 0, min: 0 },
    percentOff: { type: Number, default: 0, min: 0, max: 100 },
    minBill: { type: Number, default: 0, min: 0 },
    firstBookingOnly: { type: Boolean, default: false },
    weekdaysOnly: { type: Boolean, default: false },
    cars: { type: [String], enum: CAR_TYPES, default: null },
    categories: { type: [String], default: null },
    startsOn: { type: String, default: null },
    endsOn: { type: String, default: null },
    maxUses: { type: Number, default: null },
    active: { type: Boolean, default: true },
  },
  stamps
);

export const Coupon = mongoose.model<ICoupon>('AppCoupon', CouponSchema);

/** One use of a coupon by a phone (one per phone by default). */
export interface ICouponUse extends Document {
  code: string;
  phone: string;
  jobId: Types.ObjectId;
  released: boolean; // the booking was cancelled before confirmation
}

const CouponUseSchema = new Schema<ICouponUse>(
  {
    code: { type: String, required: true },
    phone: { type: String, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    released: { type: Boolean, default: false },
  },
  stamps
);
CouponUseSchema.index({ code: 1, phone: 1 });

export const CouponUse = mongoose.model<ICouponUse>('AppCouponUse', CouponUseSchema);

// ── Monthly plan bought by a customer ─────────────────────────────────────────

export interface IPlanSubscription extends Document {
  planId: string;
  phone: string;
  car: { type: CarType; model: string };
  price: number;
  visitsTotal: number;
  days: number;
  addressId: Types.ObjectId;
  startsOn?: string | null;
  endsOn?: string | null;
  paid: boolean;
  cancelled: boolean;
  endingRemindedOn?: string | null; // the endsOn the 3-day reminder was sent for
}

const PlanSubscriptionSchema = new Schema<IPlanSubscription>(
  {
    planId: { type: String, required: true },
    phone: { type: String, required: true, index: true },
    car: {
      type: { type: String, enum: CAR_TYPES, required: true },
      model: { type: String, default: '' },
    },
    price: { type: Number, required: true, min: 0 },
    visitsTotal: { type: Number, required: true, min: 1 },
    days: { type: Number, required: true, min: 1 },
    addressId: { type: Schema.Types.ObjectId, ref: 'AppAddress', required: true },
    startsOn: { type: String, default: null },
    endsOn: { type: String, default: null },
    paid: { type: Boolean, default: false },
    cancelled: { type: Boolean, default: false },
    endingRemindedOn: { type: String, default: null },
  },
  stamps
);

export const PlanSubscription = mongoose.model<IPlanSubscription>('AppPlanSubscription', PlanSubscriptionSchema);

// ── Days the admin closed ─────────────────────────────────────────────────────

export interface IClosedDay extends Document {
  date: string; // YYYY-MM-DD
  reason: string;
  createdBy?: string;
}

const ClosedDaySchema = new Schema<IClosedDay>(
  {
    date: { type: String, required: true, unique: true },
    reason: { type: String, required: true },
    createdBy: { type: String },
  },
  stamps
);

export const ClosedDay = mongoose.model<IClosedDay>('AppClosedDay', ClosedDaySchema);

// ── Per-day lock ──────────────────────────────────────────────────────────────
// Booking, confirming and moving a job re-plan that day's workers. Taking
// this lock first means two customers can't both get the last opening, even
// on a MongoDB without transactions.

export interface IDayLock extends Document {
  date: string;
  holder?: string | null;
  until?: Date | null;
}

const DayLockSchema = new Schema<IDayLock>({
  date: { type: String, required: true, unique: true },
  holder: { type: String, default: null },
  until: { type: Date, default: null },
});

export const DayLock = mongoose.model<IDayLock>('AppDayLock', DayLockSchema);

// ── Messages to send ──────────────────────────────────────────────────────────
// WhatsApp messages from the CleanCruisers number (contract section 10). The
// rules queue them here; the sender (S5) delivers them with approved templates.

export interface IAppMessage extends Document {
  phone: string; // 10 digits
  template: string; // key in ../whatsapp/templates.ts
  params: string[];
  text: string; // what the message says (for the admin list and test mode)
  jobId?: Types.ObjectId;
  status: 'queued' | 'sending' | 'sent' | 'failed';
  attempts: number;
  nextTryAt?: Date | null;
  sentAt?: Date | null;
  /** Sent in WhatsApp test mode: logged, not really delivered. */
  mock: boolean;
  providerId?: string;
  error?: string;
}

const AppMessageSchema = new Schema<IAppMessage>(
  {
    phone: { type: String, required: true },
    template: { type: String, required: true },
    params: { type: [String], default: [] },
    text: { type: String, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job' },
    status: { type: String, enum: ['queued', 'sending', 'sent', 'failed'], default: 'queued', index: true },
    attempts: { type: Number, default: 0 },
    nextTryAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    mock: { type: Boolean, default: false },
    providerId: { type: String },
    error: { type: String },
  },
  { timestamps: true } // real time: the sender retries on the real clock
);

export const AppMessage = mongoose.model<IAppMessage>('AppMessage', AppMessageSchema);

// ── Launch interest ("Notify me when we launch") ─────────────────────────────

/** A customer outside the served area who asked to be told when we start
 *  there. One per customer: asking again moves it to the new place. */
export interface ILaunchInterest extends Document {
  phone: string;
  pincode: string; // '' when only a map pin is known
  area: string; // the area / society as the customer typed it
  lat?: number | null;
  lng?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const LaunchInterestSchema = new Schema<ILaunchInterest>(
  {
    phone: { type: String, required: true, unique: true, match: /^[6-9]\d{9}$/ },
    pincode: { type: String, default: '', index: true },
    area: { type: String, default: '', trim: true },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  stamps
);

export const LaunchInterest = mongoose.model<ILaunchInterest>('AppLaunchInterest', LaunchInterestSchema);
