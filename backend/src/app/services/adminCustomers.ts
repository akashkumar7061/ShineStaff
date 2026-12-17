// The admin's view of the customer-app accounts: who signed up, their car,
// bookings, CleanCredit and referrals. Read-only; admins only (adminRoutes).

import Job from '../../models/Job';
import { ApiCode, ApiError } from '../errors';
import { AppAddress, AppCustomer, CreditEntry, LaunchInterest, PlanSubscription } from '../models/customer';
import { isoIst, now } from '../time';
import { appState, creditBalance } from './common';
import { planView } from './bookings';

export const CUSTOMERS_PAGE_SIZE = 50;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The jobs an app account still owns (not those of a deleted account). */
const ownJobs = (filter: Record<string, unknown>) =>
  Job.find({ source: 'app', 'app.accountDeletedAt': null, ...filter });

export const listCustomers = async (opts: { q?: string; page?: number }) => {
  const q = (opts.q ?? '').trim();
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const filter: Record<string, unknown> = {};
  if (q) {
    // "+91 98111", "91-98111" or "919811111111": search the 10-digit part only.
    let digits = q.replace(/^\+?91[\s-]+/, '').replace(/^\+91/, '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    const or: Record<string, unknown>[] = [{ name: { $regex: escapeRe(q), $options: 'i' } }];
    if (digits.length >= 3) or.push({ phone: { $regex: escapeRe(digits.slice(-10)) } });
    filter.$or = or;
  }

  const [total, rows] = await Promise.all([
    AppCustomer.countDocuments(filter),
    AppCustomer.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * CUSTOMERS_PAGE_SIZE)
      .limit(CUSTOMERS_PAGE_SIZE)
      .lean(),
  ]);

  const phones = rows.map((c) => c.phone);
  const counts = await Job.aggregate<{ _id: string; bookings: number; completed: number; lastDate: string | null }>([
    { $match: { source: 'app', 'app.accountDeletedAt': null, 'app.phone': { $in: phones } } },
    {
      $group: {
        _id: '$app.phone',
        bookings: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        lastDate: { $max: '$date' },
      },
    },
  ]);
  const byPhone = new Map(counts.map((c) => [c._id, c]));

  const customers = [];
  for (const c of rows) {
    const n = byPhone.get(c.phone);
    customers.push({
      phone: c.phone,
      name: c.name ?? '',
      car: c.car?.type ? { type: c.car.type, model: c.car.model ?? '' } : null,
      joinedAt: isoIst((c as unknown as { createdAt: Date }).createdAt),
      bookings: n?.bookings ?? 0,
      completed: n?.completed ?? 0,
      lastBookingDate: n?.lastDate ?? null,
      credit: await creditBalance(c.phone),
      referredBy: c.referredBy ?? null,
    });
  }

  const weekAgo = new Date(now().getTime() - 7 * 24 * 3_600_000);
  const bookedPhones = await Job.distinct('app.phone', { source: 'app', 'app.accountDeletedAt': null });
  const [all, joinedThisWeek, booked] = await Promise.all([
    AppCustomer.estimatedDocumentCount(),
    AppCustomer.countDocuments({ createdAt: { $gte: weekAgo } }),
    AppCustomer.countDocuments({ phone: { $in: bookedPhones } }),
  ]);

  return {
    customers,
    total,
    page,
    pageSize: CUSTOMERS_PAGE_SIZE,
    stats: { all, joinedThisWeek, booked },
  };
};

export const customerDetail = async (phone: string) => {
  const c = /^[6-9]\d{9}$/.test(phone) ? await AppCustomer.findOne({ phone }).lean() : null;
  if (!c) throw new ApiError(ApiCode.notFound, 'Customer not found.');

  const [addresses, jobs, entries, subs, referred, credit] = await Promise.all([
    AppAddress.find({ phone }).sort({ isDefault: -1, _id: 1 }).lean(),
    ownJobs({ 'app.phone': phone }).sort({ date: -1, 'app.startMinute': -1 }).lean(),
    CreditEntry.find({ phone }).sort({ _id: -1 }).limit(100).lean(),
    PlanSubscription.find({ phone }).sort({ _id: -1 }),
    AppCustomer.find({ referredBy: phone }).select('phone name createdAt').sort({ createdAt: -1 }).lean(),
    creditBalance(phone),
  ]);

  return {
    customer: {
      phone: c.phone,
      name: c.name ?? '',
      car: c.car?.type ? { type: c.car.type, model: c.car.model ?? '' } : null,
      joinedAt: isoIst((c as unknown as { createdAt: Date }).createdAt),
      referralCode: c.referralCode,
      referredBy: c.referredBy ?? null,
      referralRewarded: !!c.referralRewarded,
      lateFeeDue: c.lateFeeDue ?? 0,
      noShows: c.noShows ?? 0,
      credit,
    },
    addresses: addresses.map((a) => ({
      id: String(a._id),
      label: a.label,
      line: a.line,
      isDefault: !!a.isDefault,
      coverage: a.coverage,
    })),
    bookings: jobs.map((j) => ({
      ref: j.app!.ref,
      date: j.date ?? null,
      startMinute: j.app!.startMinute,
      serviceId: j.app!.serviceId,
      title: j.title ?? '',
      status: appState(j),
      total: (j.app!.bill as { total?: number } | undefined)?.total ?? null,
    })),
    credit: entries.map((e) => ({
      at: isoIst((e as unknown as { createdAt: Date }).createdAt),
      kind: e.kind,
      amount: e.amount,
      note: e.note ?? '',
      bookingRef: e.bookingRef ?? null,
    })),
    plans: await Promise.all(subs.map((s) => planView(s))),
    referred: referred.map((r) => ({
      phone: r.phone,
      name: r.name ?? '',
      joinedAt: isoIst((r as unknown as { createdAt: Date }).createdAt),
    })),
  };
};


// ── Waiting areas ("Notify me when we launch") ───────────────────────────────

/**
 * Where customers outside the served area are waiting: one row per pincode
 * (most people first), and the latest requests with who asked, so the team
 * can message them on WhatsApp when they start there.
 */
export const waitingAreas = async () => {
  const all = await LaunchInterest.find().sort({ updatedAt: -1 }).lean();
  const names = new Map(
    (await AppCustomer.find({ phone: { $in: all.map((x) => x.phone) } }).select('phone name').lean()).map((c) => [c.phone, c.name])
  );
  const byPin = new Map<string, { pincode: string; count: number; lastAt: Date; areas: string[] }>();
  for (const x of all) {
    const key = x.pincode || 'map pin only';
    const row = byPin.get(key) ?? { pincode: key, count: 0, lastAt: x.updatedAt, areas: [] };
    row.count += 1;
    if (x.updatedAt > row.lastAt) row.lastAt = x.updatedAt;
    const a = x.area.trim();
    if (a && row.areas.length < 3 && !row.areas.some((y) => y.toLowerCase() === a.toLowerCase())) row.areas.push(a);
    byPin.set(key, row);
  }
  return {
    total: all.length,
    areas: [...byPin.values()]
      .sort((a, b) => b.count - a.count || b.lastAt.getTime() - a.lastAt.getTime())
      .map((r) => ({ ...r, lastAt: isoIst(r.lastAt) })),
    recent: all.slice(0, 200).map((x) => ({
      phone: x.phone,
      name: names.get(x.phone) ?? '',
      pincode: x.pincode,
      area: x.area,
      at: isoIst(x.updatedAt),
    })),
  };
};
