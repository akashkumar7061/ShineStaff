// Admin editing of what the customer app sells and its rules (parity spec
// A2, A3, A7, J): services and prices, plans, coupons, app settings, closed
// days. Every change bumps the catalog version so the app reloads prices.

import { AppSettings, appSettings, IAppSettings } from '../models/AppSettings';
import { CAR_TYPES, CatalogPlan, CatalogService } from '../models/catalog';
import { ClosedDay, Coupon, CouponUse } from '../models/customer';
import { AdminError } from '../errors';
import { isDateKey, todayKey } from '../time';
import { cleanTemplates } from '../messageTemplates';

const bumpVersion = async (): Promise<void> => {
  await AppSettings.updateOne({ settingsId: 'app' }, { $set: { catalogVersion: new Date().toISOString() } }, { upsert: true });
};

type Obj = Record<string, unknown>;

const money = (v: unknown, what: string, max = 100_000): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max) throw new AdminError(`${what}: enter a whole number`);
  return v;
};

const perCar = (v: unknown, what: string, max: number) => {
  const o = (v ?? {}) as Obj;
  return Object.fromEntries(CAR_TYPES.map((c) => [c, money(o[c], `${what} (${c})`, max)])) as Record<(typeof CAR_TYPES)[number], number>;
};

// ── Services and plans ────────────────────────────────────────────────────────

/** The full catalog, including material costs and switched-off items (admin only). */
export const adminCatalog = async () => ({
  services: await CatalogService.find({}).sort({ sortOrder: 1, _id: 1 }).lean(),
  plans: await CatalogPlan.find({}).sort({ _id: 1 }).lean(),
});

export const updateService = async (serviceId: string, body: Obj) => {
  const svc = await CatalogService.findOne({ serviceId });
  if (!svc) throw new AdminError('Service not found');
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length < 3) throw new AdminError('Name is too short');
    svc.name = body.name.trim();
  }
  if (body.active !== undefined) svc.active = body.active === true;
  if (body.prices !== undefined) svc.prices = perCar(body.prices, 'Price', 100_000);
  if (body.durationMinutes !== undefined) {
    const d = perCar(body.durationMinutes, 'Minutes', 10 * 60);
    if (Object.values(d).some((m) => m < 15)) throw new AdminError('A service takes at least 15 minutes');
    svc.durationMinutes = d;
  }
  if (body.materialCost !== undefined) svc.materialCost = money(body.materialCost, 'Material cost');
  if (body.extras !== undefined) {
    if (!Array.isArray(body.extras)) throw new AdminError('Extras must be a list');
    svc.extras = body.extras.map((raw) => {
      const e = raw as Obj;
      if (typeof e.id !== 'string' || typeof e.name !== 'string' || !e.id.trim() || !e.name.trim()) {
        throw new AdminError('Each extra needs an id and a name');
      }
      return {
        id: e.id.trim(),
        name: e.name.trim(),
        price: money(e.price, `${e.name} price`),
        maxQty: Math.max(1, money(e.maxQty ?? 1, `${e.name} max quantity`, 20)),
        unit: typeof e.unit === 'string' && e.unit.trim() ? e.unit.trim() : null,
        minutes: money(e.minutes ?? 0, `${e.name} minutes`, 600),
        materialCost: money(e.materialCost ?? 0, `${e.name} material cost`),
      };
    });
  }
  await svc.save();
  await bumpVersion();
  return svc.toObject();
};

export const updatePlan = async (planId: string, body: Obj) => {
  const p = await CatalogPlan.findOne({ planId });
  if (!p) throw new AdminError('Plan not found');
  if (body.active !== undefined) p.active = body.active === true;
  if (body.prices !== undefined) p.prices = perCar(body.prices, 'Price', 100_000);
  if (body.onlyInAreas !== undefined) p.onlyInAreas = body.onlyInAreas === true;
  if (body.includes !== undefined) {
    if (!Array.isArray(body.includes) || body.includes.some((x) => typeof x !== 'string')) throw new AdminError('Includes must be a list');
    p.includes = (body.includes as string[]).map((x) => x.trim()).filter(Boolean);
  }
  await p.save();
  await bumpVersion();
  return p.toObject();
};

// ── Coupons ───────────────────────────────────────────────────────────────────

export const coupons = async () => {
  const list = await Coupon.find({}).sort({ _id: 1 }).lean();
  const uses = await CouponUse.aggregate<{ _id: string; n: number }>([
    { $match: { released: false } },
    { $group: { _id: '$code', n: { $sum: 1 } } },
  ]);
  const count = new Map(uses.map((u) => [u._id, u.n]));
  return list.map((c) => ({ ...c, uses: count.get(c.code) ?? 0 }));
};

const couponFields = (body: Obj) => {
  const out: Obj = {};
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) throw new AdminError('Add a title');
    out.title = body.title.trim();
  }
  for (const k of ['flatOff', 'minBill'] as const) if (body[k] !== undefined) out[k] = money(body[k], k);
  if (body.percentOff !== undefined) out.percentOff = money(body.percentOff, 'Percent off', 100);
  for (const k of ['firstBookingOnly', 'weekdaysOnly', 'active'] as const) if (body[k] !== undefined) out[k] = body[k] === true;
  if (body.cars !== undefined) {
    const cars = body.cars === null ? null : (body.cars as unknown[]);
    if (cars && (!Array.isArray(cars) || cars.some((c) => !CAR_TYPES.includes(c as never)))) throw new AdminError('Unknown car type');
    out.cars = cars && cars.length ? cars : null;
  }
  if (body.categories !== undefined) {
    const cats = body.categories === null ? null : (body.categories as unknown[]);
    if (cats && (!Array.isArray(cats) || cats.some((c) => c !== 'wash' && c !== 'detailing'))) throw new AdminError('Unknown category');
    out.categories = cats && cats.length ? cats : null;
  }
  for (const k of ['startsOn', 'endsOn'] as const) {
    if (body[k] !== undefined) {
      if (body[k] !== null && body[k] !== '' && !isDateKey(body[k])) throw new AdminError('Dates are YYYY-MM-DD');
      out[k] = body[k] || null;
    }
  }
  if (body.maxUses !== undefined) out.maxUses = body.maxUses === null || body.maxUses === '' ? null : money(body.maxUses, 'Max uses');
  return out;
};

export const createCoupon = async (body: Obj) => {
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new AdminError('Code: 3–20 letters or digits');
  if (await Coupon.exists({ code })) throw new AdminError('That code already exists');
  const f = couponFields(body);
  if (!f.title) throw new AdminError('Add a title');
  if (!f.flatOff && !f.percentOff) throw new AdminError('Set ₹ off or % off');
  return (await Coupon.create({ code, ...f })).toObject();
};

export const updateCoupon = async (code: string, body: Obj) => {
  const c = await Coupon.findOne({ code: code.toUpperCase() });
  if (!c) throw new AdminError('Coupon not found');
  c.set(couponFields(body));
  if (!c.flatOff && !c.percentOff) throw new AdminError('Set ₹ off or % off');
  await c.save();
  return c.toObject();
};

// ── App settings ──────────────────────────────────────────────────────────────

/** Number settings the admin may change, with the allowed range. */
const NUMBER_FIELDS: Partial<Record<keyof IAppSettings, [number, number]>> = {
  open: [0, 24 * 60],
  close: [0, 24 * 60],
  firstArrival: [0, 24 * 60],
  slotStep: [15, 120],
  minLeadMinutes: [0, 24 * 60],
  bookingWindowDays: [1, 60],
  travelMinutes: [0, 120],
  bufferMinutes: [0, 120],
  lunchMinutes: [0, 120],
  lunchFrom: [0, 24 * 60],
  lunchTo: [0, 24 * 60],
  maxLegKm: [1, 200],
  confirmWithinMinutes: [15, 24 * 60],
  pendingLimit: [1, 10],
  workerCostPerMinute: [0, 100],
  travelCostPerTrip: [0, 2000],
  marginFloor: [0, 5000],
  gstRate: [0, 28],
  cancelFreeHours: [0, 72],
  cancelFeeHours: [0, 72],
  cancelFee: [0, 5000],
  cashbackPercent: [0, 50],
  creditExpiryDays: [1, 730],
  referralReward: [0, 5000],
  referralMinBill: [0, 100_000],
  rainCredit: [0, 5000],
  sameBuildingOff: [0, 5000],
  secondCarOff: [0, 5000],
  planMissExtensionDays: [0, 60],
  offerHours: [1, 72],
  changeMinutes: [5, 240],
};
const TEXT_FIELDS: Array<keyof IAppSettings> = [
  'supportWhatsApp',
  'gstin',
  'legalName',
  'invoiceAddress',
  'sacCode',
  'invoicePrefix',
  'minAppVersion',
];
const LIST_FIELDS: Array<keyof IAppSettings> = ['coveredPincodePrefixes', 'planPincodes'];

export const getAppSettings = async () => {
  const s = (await appSettings()).toObject();
  return s;
};

export const updateAppSettings = async (body: Obj) => {
  const s = await appSettings();
  const set: Obj = {};
  for (const [k, range] of Object.entries(NUMBER_FIELDS)) {
    if (body[k] === undefined) continue;
    const v = body[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < range![0] || v > range![1]) {
      throw new AdminError(`${k}: must be between ${range![0]} and ${range![1]}`);
    }
    set[k] = v;
  }
  for (const k of TEXT_FIELDS) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== 'string' || (body[k] as string).length > 300) throw new AdminError(`${k}: text too long`);
    set[k] = (body[k] as string).trim();
  }
  if (body.messageTemplates !== undefined) {
    try {
      set.messageTemplates = cleanTemplates(body.messageTemplates);
    } catch (e) {
      throw new AdminError((e as Error).message);
    }
  }
  for (const k of LIST_FIELDS) {
    if (body[k] === undefined) continue;
    const v = body[k];
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !/^\d{2,6}$/.test(x.trim()))) {
      throw new AdminError(`${k}: a list of pincodes or pincode starts`);
    }
    set[k] = [...new Set((v as string[]).map((x) => x.trim()))];
  }
  if (typeof set.gstin === 'string' && set.gstin && !/^[0-9A-Z]{15}$/.test(set.gstin as string)) {
    throw new AdminError('GSTIN has 15 letters and digits');
  }
  const next = { ...s.toObject(), ...set } as IAppSettings;
  if (next.open >= next.close) throw new AdminError('Opening time must be before closing time');
  if (next.firstArrival < next.open || next.firstArrival >= next.close) throw new AdminError('First arrival must be within working hours');
  if (next.lunchFrom + next.lunchMinutes > next.lunchTo) throw new AdminError('Lunch window is shorter than lunch');
  if (next.cancelFeeHours > next.cancelFreeHours) throw new AdminError('Fee hours must not be more than free hours');
  s.set(set);
  await s.save();
  return s.toObject();
};

// ── Closed days ───────────────────────────────────────────────────────────────

export const closedDays = async () => ClosedDay.find({ date: { $gte: todayKey() } }).sort({ date: 1 }).lean();
