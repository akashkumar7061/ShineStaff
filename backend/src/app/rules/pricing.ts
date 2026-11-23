// Money rules (parity spec J1–J5), pure functions. Ported from the app's
// FakeApi (`_price`, FakeCoupon), which is the reference.

import { CarType } from '../models/catalog';

export interface BillItem {
  kind: 'service' | 'extra' | 'plan';
  name: string;
  qty: number;
  amount: number;
}

export interface BillDiscount {
  kind: 'coupon' | 'auto' | 'credit' | 'plan';
  code?: string;
  name?: string;
  amount: number;
}

export interface GstSplit {
  taxable: number;
  cgst: number;
  sgst: number;
  /** Customer in another state than the business (e.g. Noida with a Delhi GSTIN): all tax is IGST. */
  igst?: number;
  rate: number;
}

export interface Bill {
  items: BillItem[];
  subtotal: number;
  discounts: BillDiscount[];
  lateCancelFee: number;
  total: number;
  gst: GstSplit;
  discountCapNote: string | null;
  payAfterService: boolean;
}

/**
 * Splits a GST-inclusive total so the parts add up to it: CGST + SGST in
 * the business's own state, IGST for a customer in another state.
 */
export const gstOfInclusive = (total: number, rate = 18, sameState = true): GstSplit => {
  const taxable = Math.round((total * 100) / (100 + rate));
  const tax = total - taxable;
  if (!sameState) return { taxable, cgst: 0, sgst: 0, igst: tax, rate };
  const cgst = Math.floor(tax / 2);
  return { taxable, cgst, sgst: tax - cgst, rate };
};

export const CAR_NAMES: Record<CarType, string> = {
  hatchback: 'Hatchback',
  sedan: 'Sedan',
  suv: 'SUV',
  luxury: 'Luxury',
};

// ── Coupons (J2) ──────────────────────────────────────────────────────────────

export interface CouponRule {
  code: string;
  title: string;
  flatOff: number;
  percentOff: number;
  minBill: number;
  firstBookingOnly: boolean;
  weekdaysOnly: boolean;
  cars?: CarType[] | null;
  categories?: string[] | null;
  startsOn?: string | null;
  endsOn?: string | null;
  active: boolean;
}

export const couponHeadline = (c: CouponRule): string =>
  c.percentOff > 0 ? `${c.percentOff}% OFF` : `₹${c.flatOff} OFF`;

export const couponConditions = (c: CouponRule): string[] => [
  ...(c.firstBookingOnly ? ['First booking only'] : []),
  ...(c.minBill > 0 ? [`Min. bill ₹${c.minBill}`] : []),
  ...(c.weekdaysOnly ? ['Monday to Friday'] : []),
  ...(c.cars?.length ? [`${c.cars.map((x) => CAR_NAMES[x]).join(' / ')} only`] : []),
  ...(c.categories?.length ? [`${c.categories.join(' / ')} only`] : []),
];

/** Why the coupon can't be used, or null. [weekday]: 0 = Sunday. */
export const couponWhyNot = (
  c: CouponRule,
  x: {
    subtotal: number;
    car: CarType;
    category: string;
    date: string;
    weekday: number;
    firstBooking: boolean;
    usedBefore: boolean;
    usesLeft: boolean;
  }
): string | null => {
  if (!c.active || (c.startsOn && x.date < c.startsOn) || (c.endsOn && x.date > c.endsOn) || !x.usesLeft) {
    return 'This offer has ended';
  }
  if (x.usedBefore) return 'You have already used this offer';
  if (c.firstBookingOnly && !x.firstBooking) return 'Only for a first booking';
  if (c.categories?.length && !c.categories.includes(x.category)) return 'Not valid on this service';
  if (c.cars?.length && !c.cars.includes(x.car)) return `Only for ${c.cars.map((k) => CAR_NAMES[k]).join(' / ')}`;
  if (c.weekdaysOnly && (x.weekday === 0 || x.weekday === 6)) return 'Only for Monday to Friday';
  if (x.subtotal < c.minBill) return `Add ₹${c.minBill - x.subtotal} more to use it`;
  return null;
};

export const couponAmount = (c: CouponRule, subtotal: number): number =>
  c.percentOff > 0 ? Math.floor((subtotal * c.percentOff) / 100) : Math.max(0, Math.min(c.flatOff, subtotal));

// ── Margin floor (J1) ─────────────────────────────────────────────────────────

export interface CostSettings {
  workerCostPerMinute: number;
  travelCostPerTrip: number;
  marginFloor: number;
  gstRate: number;
}

/** Rupees of cost for a job: worker time, travel, materials. */
export const jobCost = (s: CostSettings, durationMinutes: number, materials: number, travel: boolean): number =>
  durationMinutes * s.workerCostPerMinute + (travel ? s.travelCostPerTrip : 0) + materials;

/** Most discount a bill can take and still leave the margin floor. */
export const maxDiscount = (s: CostSettings, subtotal: number, cost: number): number =>
  Math.max(0, Math.floor(subtotal - ((cost + s.marginFloor) * (100 + s.gstRate)) / 100));

/**
 * Applies discounts in order (automatic offer, coupon, credit) without going
 * past [cap]. Returns what each one actually took.
 */
export class DiscountRoom {
  readonly discounts: BillDiscount[] = [];
  private room: number;
  capped = false;
  constructor(readonly cap: number) {
    this.room = cap;
  }
  /** Adds what fits; returns the amount taken. */
  add(d: BillDiscount): number {
    const take = Math.min(d.amount, this.room);
    if (take < d.amount) this.capped = true;
    if (take > 0) {
      this.discounts.push({ ...d, amount: take });
      this.room -= take;
    }
    return take;
  }
}
