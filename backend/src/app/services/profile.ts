// Public calls and the customer's own data (contract sections 3, 4, 7, 9).

import Job from '../../models/Job';
import { CatalogPlan, CatalogService } from '../models/catalog';
import { AppAddress, AppCustomer, AppMessage, Coupon, CreditEntry, LaunchInterest, PlanSubscription } from '../models/customer';
import { deleteFirebaseUser } from '../auth';
import { ApiCode, ApiError, invalid } from '../errors';
import { couponConditions, couponHeadline } from '../rules/pricing';
import { hhmm, isoIst } from '../time';
import { AppState, appState, coverageFor, creditLots, getCustomer, isObjectId, isUpcoming, savedAddressView, walletEntryView } from './common';
import { checkedAddress, isFirstBooking, myPlans, settings } from './bookings';
import { AddressIn } from './common';
import { CarType } from '../models/catalog';

/** The app's Play Store page, sent in the invite message. */
const APP_STORE_LINK = 'https://play.google.com/store/apps/details?id=com.cleancruisers.in';

export const config = async () => {
  const s = await settings();
  return {
    workingHours: { open: hhmm(s.open), close: hhmm(s.close) },
    confirmWithinMinutes: s.confirmWithinMinutes,
    bookingWindowDays: s.bookingWindowDays,
    cancelPolicy: { freeHoursBefore: s.cancelFreeHours, feeHoursBefore: s.cancelFeeHours, fee: s.cancelFee },
    supportWhatsApp: s.supportWhatsApp,
    catalogVersion: s.catalogVersion,
    minAppVersion: s.minAppVersion,
  };
};

/** The catalog without internal costs (material cost is never sent). */
export const catalog = async () => {
  const s = await settings();
  const services = await CatalogService.find({}).sort({ sortOrder: 1, _id: 1 }).lean();
  const plans = await CatalogPlan.find({ active: true }).sort({ _id: 1 }).lean();
  return {
    version: s.catalogVersion,
    services: services.map((x) => ({
      id: x.serviceId,
      category: x.category,
      name: x.name,
      active: x.active,
      prices: x.prices,
      durationMinutes: x.durationMinutes,
      extras: x.extras.map((e) => ({ id: e.id, name: e.name, price: e.price, maxQty: e.maxQty, unit: e.unit ?? null, minutes: e.minutes })),
    })),
    plans: plans.map((p) => ({
      id: p.planId,
      name: p.name,
      serviceId: p.serviceId,
      visits: p.visits,
      days: p.days,
      prices: p.prices,
      includes: p.includes,
      onlyInAreas: p.onlyInAreas,
    })),
  };
};

export const offers = async () => {
  const list = await Coupon.find({ active: true }).sort({ _id: 1 }).lean();
  return list.map((c) => ({
    code: c.code,
    title: c.title,
    headline: couponHeadline(c),
    conditions: couponConditions(c),
    validTill: c.endsOn ?? null,
  }));
};

export const coverage = async (x: { lat?: number; lng?: number; pincode?: string }) => {
  const c = coverageFor(await settings(), x);
  return { coverage: c, areaName: c === 'covered' ? 'Delhi NCR' : null };
};

// ── Launch interest ───────────────────────────────────────────────────────────

const launchInterestView = (x: { pincode: string; area: string; updatedAt: Date } | null) => ({
  registered: !!x,
  pincode: x?.pincode || null,
  area: x?.area || null,
  at: x ? isoIst(x.updatedAt) : null,
});

/** Has this customer asked to be told when we launch in their area? */
export const launchInterest = async (phone: string) =>
  launchInterestView(await LaunchInterest.findOne({ phone }).lean());

/** "Notify me when we launch": saves where the customer is (one entry each). */
export const notifyOnLaunch = async (
  phone: string,
  x: { pincode: string; area: string; lat: number | null; lng: number | null }
) => {
  if (!x.pincode && (x.lat === null || x.lng === null)) {
    throw invalid('pincode', 'Add your pincode or use your location first.');
  }
  const saved = await LaunchInterest.findOneAndUpdate(
    { phone },
    { $set: { pincode: x.pincode, area: x.area, lat: x.lat, lng: x.lng } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return launchInterestView(saved);
};

// ── Profile ───────────────────────────────────────────────────────────────────

/** A friend's code can be added once, until the customer's first wash is
 *  done: the reward is only given on that first completed wash. */
const hasCompletedWash = async (phone: string) =>
  !!(await Job.exists({ source: 'app', 'app.phone': phone, status: 'completed' }));

export const me = async (phone: string, firebaseUid?: string) => {
  const c = await getCustomer(phone, firebaseUid);
  const lots = await creditLots(phone);
  const plans = (await myPlans(phone)).filter((p) => p.status === 'active' || p.status === 'pendingFirstVisit');
  return {
    phone,
    name: c.name,
    car: c.car?.type ? { type: c.car.type, model: c.car.model ?? '' } : null,
    isFirstBooking: await isFirstBooking(phone),
    wallet: {
      balance: lots.reduce((s, l) => s + l.remaining, 0),
      nextExpiry: lots.length ? { amount: lots[0].remaining, on: lots[0].expiresOn } : null,
    },
    referralCode: c.referralCode,
    canAddFriendCode: !c.referredBy && !(await hasCompletedWash(phone)),
    activePlans: plans,
    lateCancelFeeDue: c.lateFeeDue,
  };
};

export const updateMe = async (
  phone: string,
  x: { name?: string; car?: { type: CarType; model: string }; referralCode?: string }
) => {
  const c = await getCustomer(phone);
  if (x.name !== undefined) {
    if (x.name.trim().length < 2) throw invalid('name', 'Please enter your name.');
    c.name = x.name.trim();
  }
  if (x.car) c.car = x.car;
  const code = x.referralCode?.trim().toUpperCase();
  if (code) {
    if (c.referredBy) throw invalid('referralCode', 'A referral code is already added.');
    if (await hasCompletedWash(phone)) {
      throw invalid('referralCode', 'Friend codes can only be added before your first wash is done.');
    }
    const owner = await AppCustomer.findOne({ referralCode: code }).lean();
    if (!owner || owner.phone === phone) throw invalid('referralCode', 'This referral code is not valid.');
    c.referredBy = owner.phone;
  }
  await c.save();
  return me(phone);
};

// ── Deleting the account ──────────────────────────────────────────────────────

/**
 * Deletes the customer's app account (Play Store rule): profile, saved
 * addresses, CleanCredit, plans that ended, WhatsApp message log and the
 * Firebase login. Past bookings stay for the accounts (GST invoices) but no
 * app account sees them again. Which offers the number has used is kept, so
 * a one-time offer can't be taken again by signing up again.
 * Refused while a booking is coming up or a plan is running.
 */
export const deleteAccount = async (phone: string) => {
  const c = await AppCustomer.findOne({ phone });
  if (!c) {
    await LaunchInterest.deleteMany({ phone });
    return { deleted: true };
  }
  const jobs = await Job.find({ source: 'app', 'app.phone': phone, 'app.accountDeletedAt': null })
    .select('_id status workerId app')
    .lean();
  if (jobs.some((j) => isUpcoming(appState(j)))) {
    throw new ApiError(
      ApiCode.changeNotAllowed,
      'You have a booking coming up. Cancel it first, then delete your account.'
    );
  }
  if ((await myPlans(phone)).some((p) => p.status === 'active' || p.status === 'pendingFirstVisit')) {
    throw new ApiError(ApiCode.changeNotAllowed, 'Your monthly plan is still running. Cancel it first, then delete your account.');
  }
  // The login first: if that fails, nothing is deleted and they can try again.
  if (c.firebaseUid) await deleteFirebaseUser(c.firebaseUid);
  await Job.updateMany(
    { source: 'app', 'app.phone': phone, 'app.accountDeletedAt': null },
    { $set: { 'app.accountDeletedAt': new Date(), 'app.addressId': null } }
  );
  await Promise.all([
    AppAddress.deleteMany({ phone }),
    CreditEntry.deleteMany({ phone }),
    PlanSubscription.deleteMany({ phone }),
    AppMessage.deleteMany({ phone }),
    LaunchInterest.deleteMany({ phone }),
  ]);
  await AppCustomer.deleteOne({ _id: c._id });
  console.info(`[app api] an app account was deleted (${jobs.length} past bookings kept for the accounts)`);
  return { deleted: true };
};

// ── Addresses ─────────────────────────────────────────────────────────────────

export const addresses = async (phone: string) =>
  (await AppAddress.find({ phone }).sort({ _id: 1 })).map(savedAddressView);

export const addAddress = async (phone: string, a: AddressIn & { isDefault?: boolean }) => {
  const s = await settings();
  const checked = checkedAddress(s, a);
  const count = await AppAddress.countDocuments({ phone });
  const isDefault = count === 0 || Boolean(a.isDefault);
  if (isDefault) await AppAddress.updateMany({ phone }, { $set: { isDefault: false } });
  const saved = await AppAddress.create({ phone, ...checked, isDefault });
  return savedAddressView(saved);
};

const ownAddress = async (phone: string, id: string) => {
  const a = isObjectId(id) ? await AppAddress.findOne({ _id: id, phone }) : null;
  if (!a) throw new ApiError(ApiCode.notFound, 'Address not found.');
  return a;
};

export const updateAddress = async (phone: string, id: string, a: AddressIn & { isDefault?: boolean }) => {
  const s = await settings();
  const doc = await ownAddress(phone, id);
  const checked = checkedAddress(s, a);
  if (a.isDefault) await AppAddress.updateMany({ phone, _id: { $ne: doc._id } }, { $set: { isDefault: false } });
  doc.set({ ...checked, isDefault: a.isDefault ?? doc.isDefault });
  await doc.save();
  return savedAddressView(doc);
};

export const deleteAddress = async (phone: string, id: string) => {
  const doc = await ownAddress(phone, id);
  const jobs = await Job.find({ source: 'app', 'app.phone': phone, 'app.addressId': doc._id }).lean();
  if (jobs.some((j) => isUpcoming(appState(j)))) {
    throw new ApiError(ApiCode.changeNotAllowed, 'An upcoming booking uses this address.');
  }
  await doc.deleteOne();
  if (!(await AppAddress.exists({ phone, isDefault: true }))) {
    const first = await AppAddress.findOne({ phone }).sort({ _id: 1 });
    if (first) {
      first.isDefault = true;
      await first.save();
    }
  }
};

// ── Wallet and referral ───────────────────────────────────────────────────────

export const wallet = async (phone: string) => {
  const lots = await creditLots(phone);
  const entries = await CreditEntry.find({ phone }).sort({ createdAt: -1, _id: -1 });
  return { balance: lots.reduce((s, l) => s + l.remaining, 0), entries: entries.map(walletEntryView) };
};

export const referral = async (phone: string) => {
  const s = await settings();
  const c = await getCustomer(phone);
  const joined = await AppCustomer.find({ referredBy: phone }).lean();
  return {
    code: c.referralCode,
    rewardEach: s.referralReward,
    joined: joined.length,
    rewarded: joined.filter((x) => x.referralRewarded).length,
    shareText:
      'Get your car washed at your doorstep with CleanCruisers. ' +
      `Download the app: ${APP_STORE_LINK} ` +
      `Enter my code ${c.referralCode} when you sign up and we both get ₹${s.referralReward} CleanCredit.`,
  };
};
