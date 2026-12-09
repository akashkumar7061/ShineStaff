// S2: the customer-app API and its business rules. These are the cases of
// the app's test/fake_api_test.dart (the reference implementation), run
// against ShineStaff over HTTP on a local throw-away database.
//
// Clock: Monday 23 Nov 2026, 10:00 IST. "Tue" is the next day; worker 1 is
// off on Tuesdays, so 4 workers work that day and only worker 4 does detailing.

process.env.APP_AUTH_DEV = 'true';

import express from 'express';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import Job from '../../src/models/Job';
import User from '../../src/models/User';
import { appRouter } from '../../src/app/routes';
import { setVerifierForTests } from '../../src/app/auth';
import { setClockForTests, istDate, staffSlot } from '../../src/app/time';
import { seedAppData } from '../../src/app/seed/seedAppData';
import { AppAddress, AppCustomer, AppMessage, CreditEntry } from '../../src/app/models/customer';
import { gstOfInclusive } from '../../src/app/rules/pricing';
import * as admin from '../../src/app/services/admin';

useTestDb();

const mon = '2026-11-23';
const tue = '2026-11-24';
const wed = '2026-11-25';
const sat = '2026-11-28';
const at = (h: number, m = 0) => h * 60 + m;
const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const hatch = { type: 'hatchback', model: 'Swift' };
const sedan = { type: 'sedan', model: 'City' };

const server = express().use(express.json()).use('/api/app/v1', appRouter());

let nowT: Date;
const setNow = (day: string, minute: number) => {
  nowT = istDate(day, minute);
};
let phone = '9876543210';
const workers: Record<string, string> = {};

type Method = 'get' | 'post' | 'put' | 'delete';
const call = async (method: Method, path: string, body?: unknown) => {
  const r = request(server)[method](`/api/app/v1${path}`).set('Authorization', `Bearer dev:${phone}`);
  return body === undefined ? r : r.send(body as object);
};
const ok = async (method: Method, path: string, body?: unknown) => {
  const res = await call(method, path, body);
  if (res.status >= 300) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
const expectCode = async (method: Method, path: string, body: unknown, code: string) => {
  const res = await call(method, path, body);
  expect(res.body?.error?.code).toBe(code);
  return res.body.error;
};
const signIn = (p: string) => {
  phone = p;
};

/** Signs in [p] and gives it a covered address (returns the address id). */
const customer = async (p: string, o: { flat?: string; building?: string; pincode?: string } = {}) => {
  signIn(p);
  const a = await ok('post', '/addresses', {
    flat: o.flat ?? 'B-12',
    building: o.building ?? 'Green Park',
    area: 'Pocket C, Janakpuri',
    pincode: o.pincode ?? '110058',
  });
  return a.id as string;
};

const req = (
  addressId: string,
  o: {
    service?: string;
    car?: object;
    day?: string;
    start?: number;
    coupon?: string;
    credit?: boolean;
    clientRef?: string;
    planId?: string;
    expectedTotal?: number;
  } = {}
) => ({
  clientRef: o.clientRef,
  expectedTotal: o.expectedTotal,
  serviceId: o.service ?? 'wash-full',
  car: o.car ?? hatch,
  extras: [],
  slot: { date: o.day ?? tue, start: hm(o.start ?? at(9)) },
  addressId,
  couponCode: o.coupon ?? null,
  useCredit: o.credit ?? false,
  planId: o.planId ?? null,
});

const book = async (body: object) => (await ok('post', '/bookings', body)).booking;
const quote = async (body: object) => (await ok('post', '/quote', body)).quote;
const discountOf = (bill: { discounts: { kind: string; amount: number }[] }, kind: string) =>
  bill.discounts.filter((d) => d.kind === kind).reduce((s, d) => s + d.amount, 0);

/** Books, confirms, starts and completes a job. */
const completed = async (body: object) => {
  const b = await book(body);
  await admin.confirm(b.ref);
  await admin.onTheWay(b.ref);
  await admin.start(b.ref);
  return admin.complete(b.ref, 'upi');
};

const availability = async (date: string, service = 'wash-full') =>
  ok('get', `/availability?serviceId=${service}&car=hatchback&date=${date}`);
const slotAt = (a: { slots: { start: string; open: boolean; end: string }[] }, min: number) =>
  a.slots.find((s) => s.start === hm(min))!;

const addSofaShineJob = (worker: string, day: string, start: number, duration: number) =>
  Job.create({
    title: 'Sofa cleaning',
    company: 'SofaShine',
    workerId: workers[worker],
    clientName: 'Sofa customer',
    clientPhone: '9000099999',
    date: day,
    timeSlot: staffSlot(start, start + duration),
    status: 'pending',
  });

beforeEach(async () => {
  setNow(mon, at(10));
  setClockForTests(() => nowT);
  phone = '9876543210';
  await seedAppData();
  const team: Array<[string, 'CleanCruisers' | 'Both', string, string[]]> = [
    ['w1', 'CleanCruisers', 'Tuesday', ['detailing']],
    ['w2', 'CleanCruisers', 'Wednesday', []],
    ['w3', 'CleanCruisers', 'Thursday', []],
    ['w4', 'Both', 'Friday', ['detailing']],
    ['w5', 'Both', 'Monday', []],
  ];
  for (const [id, company, off, skills] of team) {
    const u = await User.create({
      name: `Worker ${id}`,
      email: `${id}@test.invalid`,
      password: 'x',
      role: 'worker',
      company,
      phone: '9000000000',
      weeklyHoliday: off,
      skills,
    });
    workers[id] = String(u._id);
  }
});

afterAll(() => setClockForTests(null));

describe('contract shapes and login', () => {
  it('a booking has every contract field, times in IST', async () => {
    const b = await book(req(await customer('9876543210')));
    for (const k of [
      'ref', 'createdAt', 'status', 'statusNote', 'confirmBy', 'service', 'car', 'extras', 'slot', 'durationMinutes',
      'address', 'coverage', 'notes', 'recipient', 'bill', 'plan', 'history', 'teamMessage', 'offer', 'pendingChange',
      'openRequest', 'payment', 'invoice', 'canCancel', 'canChangeTime', 'cancelPolicy',
    ]) {
      expect(b).toHaveProperty(k);
    }
    expect(b.ref).toMatch(/^CC-[A-Z2-9]{8}$/);
    expect(b.createdAt).toBe('2026-11-23T10:00:00+05:30');
    expect(b.slot).toEqual({ date: tue, start: '09:00', end: '11:00', label: '9 – 11 AM', open: true });
    expect(b.address.line).toBe('B-12, Green Park, Pocket C, Janakpuri');
    expect(b.cancelPolicy.freeUntil).toBe('2026-11-24T05:00:00+05:30');
    expect(b.history).toEqual([{ status: 'requested', at: '2026-11-23T10:00:00+05:30', note: 'Request sent' }]);
  });

  it('the catalog never shows material costs', async () => {
    const res = await request(server).get('/api/app/v1/catalog');
    expect(res.status).toBe(200);
    expect(res.body.services).toHaveLength(11);
    expect(JSON.stringify(res.body)).not.toContain('materialCost');
  });

  it('calls that need a login fail without one', async () => {
    const res = await request(server).get('/api/app/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('test logins only work when switched on, and never in production', async () => {
    process.env.APP_AUTH_DEV = 'false';
    expect((await call('get', '/me')).status).toBe(401);
    process.env.APP_AUTH_DEV = 'true';
    process.env.NODE_ENV = 'production';
    try {
      expect((await call('get', '/me')).status).toBe(401);
    } finally {
      process.env.NODE_ENV = 'test';
    }
  });

  it('a Firebase login gives the phone from the token, Indian numbers only', async () => {
    setVerifierForTests(async (t) => ({ uid: 'u1', phone_number: t === 'good' ? '+919811122233' : '+14155550100' }));
    try {
      const good = await request(server).get('/api/app/v1/me').set('Authorization', 'Bearer good');
      expect(good.body.phone).toBe('9811122233');
      const foreign = await request(server).get('/api/app/v1/me').set('Authorization', 'Bearer other');
      expect(foreign.status).toBe(401);
    } finally {
      setVerifierForTests(null);
    }
  });

  it('GST lines add up to the total', () => {
    expect(gstOfInclusive(449)).toEqual({ taxable: 381, cgst: 34, sgst: 34, rate: 18 });
  });

  it('a wrong field is INVALID_INPUT with the field name', async () => {
    const a = await customer('9876543210');
    const e = await expectCode('post', '/bookings', { ...req(a), car: { type: 'truck' } }, 'INVALID_INPUT');
    expect(e.details.field).toBe('car');
  });
});

describe('availability (H3, H5, working hours)', () => {
  it('start times run 8:30 → latest start that finishes by 6 PM', async () => {
    await customer('9876543210');
    const a = await availability(tue);
    expect(a.durationMinutes).toBe(120);
    expect(a.slots[0].start).toBe('08:30');
    expect(a.slots[a.slots.length - 1].start).toBe('16:00');
    expect(a.slots.every((s: { open: boolean }) => s.open)).toBe(true);
  });

  it('today, nothing sooner than 2 hours from now', async () => {
    await customer('9876543210');
    const a = await availability(mon);
    expect(a.slots.find((s: { open: boolean }) => s.open).start).toBe('12:00');
  });

  it('capacity is counted in worker hours, not slots', async () => {
    for (const p of ['9000000001', '9000000002', '9000000003', '9000000004']) await book(req(await customer(p)));
    const a = await availability(tue);
    expect(slotAt(a, at(8, 30)).open).toBe(false); // overlaps the 9:00 jobs
    expect(slotAt(a, at(9)).open).toBe(false);
    expect(slotAt(a, at(11, 30)).open).toBe(false); // travel + buffer still overlap
    expect(slotAt(a, at(12)).open).toBe(true);
  });

  it('SofaShine jobs use the shared workers too', async () => {
    await addSofaShineJob('w4', tue, at(8, 30), 270);
    await addSofaShineJob('w5', tue, at(8, 30), 270);
    await book(req(await customer('9000000001')));
    await book(req(await customer('9000000002')));
    await expectCode('post', '/bookings', req(await customer('9000000003')), 'SLOT_TAKEN');
  });

  it('a worker on approved leave is not counted', async () => {
    await admin.workerUnavailable(workers.w2, tue);
    await admin.workerUnavailable(workers.w3, tue);
    await book(req(await customer('9000000001')));
    await book(req(await customer('9000000002')));
    await expectCode('post', '/bookings', req(await customer('9000000003')), 'SLOT_TAKEN');
  });

  it('detailing needs a detailing worker', async () => {
    const a = await customer('9000000001');
    await book(req(a, { service: 'full-package', start: at(8, 30) }));
    const det = await availability(tue, 'full-package');
    const wash = await availability(tue);
    expect(slotAt(det, at(8, 30)).open).toBe(false);
    expect(slotAt(wash, at(8, 30)).open).toBe(true);
  });

  it('a long job over lunch pauses for it and is ready 30 min later', async () => {
    await customer('9876543210');
    const ten = slotAt(await availability(tue, 'full-package'), at(10));
    expect(ten.open).toBe(true);
    expect(ten.end).toBe('15:30'); // 5 h + 30 min lunch
  });

  it('a closed day offers nothing and says why', async () => {
    await admin.closeDay(tue, 'Closed for Diwali');
    await customer('9876543210');
    const a = await availability(tue);
    expect(a.slots).toEqual([]);
    expect(a.closedReason).toBe('Closed for Diwali');
  });
});

describe('sending a request', () => {
  it('a request holds its time for 2 working hours, then the admin is alerted', async () => {
    for (const p of ['9000000001', '9000000002', '9000000003', '9000000004']) await book(req(await customer(p)));
    const nineOpen = async () => slotAt(await availability(tue), at(9)).open;
    expect(await nineOpen()).toBe(false);
    setNow(mon, at(12, 1));
    expect(await nineOpen()).toBe(true);
    expect(await admin.overdue()).toHaveLength(4);
  });

  it('at most 2 requests waiting per phone (H6)', async () => {
    const a = await customer('9876543210');
    await book(req(a, { start: at(9) }));
    await book(req(a, { start: at(13) }));
    const e = await expectCode('post', '/bookings', req(a, { day: wed }), 'PENDING_LIMIT');
    expect(e.details.pending).toHaveLength(2);
  });

  it('night request: confirmed the next morning (H1)', async () => {
    setNow(mon, at(22, 10));
    const a = await customer('9876543210');
    const b = await book(req(a, { day: wed }));
    expect(b.status).toBe('requested');
    expect(b.confirmBy).toBe('2026-11-24T10:00:00+05:30');
    expect(b.statusNote).toContain('tomorrow');
    expect(b.statusNote).toContain('WhatsApp');
  });

  it('the same clientRef never creates a second booking', async () => {
    const a = await customer('9876543210');
    const b1 = await book(req(a, { clientRef: 'CC-AAAA' }));
    const b2 = await book(req(a, { clientRef: 'CC-AAAA' }));
    expect(b2.ref).toBe(b1.ref);
    expect((await ok('get', '/bookings?scope=upcoming')).bookings).toHaveLength(1);
  });

  it('two customers sending at once can’t both get the last opening', async () => {
    await addSofaShineJob('w4', tue, at(8, 30), 270);
    await addSofaShineJob('w5', tue, at(8, 30), 270);
    await book(req(await customer('9000000001')));
    const a2 = await customer('9000000002');
    const a3 = await customer('9000000003');
    const send = (p: string, a: string) =>
      request(server).post('/api/app/v1/bookings').set('Authorization', `Bearer dev:${p}`).send(req(a));
    const results = await Promise.all([send('9000000002', a2), send('9000000003', a3)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('a time off the grid or too soon is refused with alternatives', async () => {
    const a = await customer('9876543210');
    const e = await expectCode('post', '/bookings', req(a, { start: at(9, 10) }), 'SLOT_TAKEN');
    expect(e.details.alternatives.length).toBeGreaterThan(0);
    await expectCode('post', '/bookings', req(a, { day: mon, start: at(10, 30) }), 'SLOT_TAKEN');
  });

  it('a bill different from the quote is refused', async () => {
    const a = await customer('9876543210');
    const q = await quote(req(a));
    const e = await expectCode('post', '/bookings', req(a, { expectedTotal: q.bill.total - 1 }), 'PRICE_CHANGED');
    expect(e.details.quote.bill.total).toBe(q.bill.total);
  });

  it('an address outside the service area is refused', async () => {
    const a = await customer('9876543210', { pincode: '400001' });
    await expectCode('post', '/bookings', req(a), 'NOT_COVERED');
  });

  it('a booking belongs to its phone only', async () => {
    const b = await book(req(await customer('9000000001')));
    await customer('9000000002');
    await expectCode('get', `/bookings/${b.ref}`, undefined, 'NOT_YOURS');
  });

  it('the job shows up in ShineStaff for the admin', async () => {
    const b = await book(req(await customer('9876543210')));
    const j = await Job.findOne({ 'app.ref': b.ref }).lean();
    expect(j).toMatchObject({
      company: 'CleanCruisers',
      source: 'app',
      status: 'pending',
      date: tue,
      timeSlot: '09:00 AM - 11:00 AM',
      clientPhone: '9876543210',
      price: 449,
    });
    expect(j?.workerId).toBeUndefined();
  });
});

describe('money rules (J1–J4)', () => {
  it('discounts never push a job below ₹60 contribution (J1)', async () => {
    const a = await customer('9876543210');
    await admin.goodwill('9876543210', 500, 'Test');
    const wash = await quote(req(a, { credit: true }));
    expect(discountOf(wash.bill, 'credit')).toBe(63);
    expect(wash.bill.discountCapNote).toBe('Up to ₹63 off on this booking');
    expect(wash.bill.total).toBe(449 - 63);

    const bucket = await quote(req(a, { service: 'wash-bucket', credit: true }));
    expect(discountOf(bucket.bill, 'credit')).toBe(0);
    expect(bucket.bill.total).toBe(249);
  });

  it('coupons follow their rules (J2)', async () => {
    const a = await customer('9876543210');
    const low = await quote(req(a, { coupon: 'FIRST100' }));
    expect(low.coupon).toEqual({ applied: false, reason: 'Add ₹200 more to use it' });

    const wax = await quote(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100' }));
    expect(wax.coupon.applied).toBe(true);
    expect(wax.bill.total).toBe(549);

    const b = await book(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100' }));
    const again = await quote(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100', day: wed }));
    expect(again.coupon.reason).toBe('You have already used this offer');

    await admin.confirm(b.ref);
    expect((await quote(req(a, { coupon: 'FIRST50', day: wed }))).coupon.reason).toBe('Only for a first booking');
    expect((await quote(req(a, { coupon: 'WEEKDAY40', day: sat }))).coupon.reason).toBe('Only for Monday to Friday');
    expect((await quote(req(a, { coupon: 'SUVSPECIAL' }))).coupon.reason).toBe('Only for SUV');
    await expectCode('post', '/bookings', req(a, { coupon: 'NOPE', day: wed }), 'COUPON_INVALID');
  });

  it('a coupon comes back when the request is cancelled', async () => {
    const a = await customer('9876543210');
    const b = await book(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100' }));
    await ok('post', `/bookings/${b.ref}/cancel`, { reason: 'Plans changed' });
    expect((await quote(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100', day: wed }))).coupon.applied).toBe(true);
  });

  it('second car at the same home on the same day: ₹75 off (J3)', async () => {
    const a = await customer('9876543210');
    await book(req(a, { car: hatch }));
    const second = await book(req(a, { car: sedan }));
    expect(second.bill.discounts).toHaveLength(1);
    expect(second.bill.discounts[0].name).toBe('Second car, same visit');
    expect(discountOf(second.bill, 'auto')).toBe(75);
  });

  it('same building, same day: ₹50 off both bookings (J3)', async () => {
    const first = await book(req(await customer('9000000001', { flat: 'A-1' })));
    const b2 = await book(req(await customer('9000000002', { flat: 'C-4' })));
    expect(discountOf(b2.bill, 'auto')).toBe(50);
    signIn('9000000001');
    expect(discountOf((await ok('get', `/bookings/${first.ref}`)).booking.bill, 'auto')).toBe(50);
  });

  it('5% cashback on completion, expiring after 60 days (J4)', async () => {
    const a = await customer('9876543210');
    await completed(req(a));
    const w = await ok('get', '/wallet');
    expect(w.balance).toBe(22);
    expect(w.entries[0].kind).toBe('cashback');
    expect(w.entries[0].expiresOn).toBe('2027-01-22'); // 23 Nov + 60 days
    setNow('2027-01-24', at(10));
    const later = await ok('get', '/wallet');
    expect(later.balance).toBe(0);
    expect(later.entries[0].kind).toBe('expired');
  });

  it('credit used on a cancelled booking comes back', async () => {
    const a = await customer('9876543210');
    await admin.goodwill('9876543210', 500, 'Test');
    const b = await book(req(a, { credit: true }));
    expect((await ok('get', '/wallet')).balance).toBe(437);
    await ok('post', `/bookings/${b.ref}/cancel`, {});
    expect((await ok('get', '/wallet')).balance).toBe(500);
  });

  it('referral: both get ₹100 after the friend’s first completed booking', async () => {
    await customer('9000000001');
    const code = (await ok('get', '/me')).referralCode;
    const b = await customer('9000000002');
    await ok('put', '/me', { referralCode: code });
    await completed(req(b));
    expect((await ok('get', '/wallet')).balance).toBe(22 + 100);
    await expectCode('put', '/me', { referralCode: code }, 'INVALID_INPUT');
    signIn('9000000001');
    expect((await ok('get', '/wallet')).balance).toBe(100);
    expect((await ok('get', '/referral')).rewarded).toBe(1);
  });

  it('a friend’s code can be added after booking, until the first wash is done', async () => {
    await customer('9000000001');
    const code = (await ok('get', '/me')).referralCode;
    const b = await customer('9000000002');
    expect((await ok('get', '/me')).canAddFriendCode).toBe(true);
    await book(req(b)); // a request sent first, the code remembered later
    expect((await ok('get', '/me')).canAddFriendCode).toBe(true);
    await ok('put', '/me', { referralCode: code });
    expect((await ok('get', '/me')).canAddFriendCode).toBe(false);
  });

  it('no friend’s code once the first wash is done', async () => {
    await customer('9000000001');
    const code = (await ok('get', '/me')).referralCode;
    const b = await customer('9000000002');
    await completed(req(b));
    expect((await ok('get', '/me')).canAddFriendCode).toBe(false);
    await expectCode('put', '/me', { referralCode: code }, 'INVALID_INPUT');
  });

  it('a wrong friend’s code saves nothing else from the same request', async () => {
    await customer('9000000002');
    await expectCode('put', '/me', { name: 'Priya', referralCode: 'NOPE123' }, 'INVALID_INPUT');
    expect((await ok('get', '/me')).name).not.toBe('Priya');
  });

  it('the invite message says where to get the app and when to enter the code', async () => {
    await customer('9000000001');
    const r = await ok('get', '/referral');
    expect(r.shareText).toContain('play.google.com/store/apps/details?id=com.cleancruisers.in');
    expect(r.shareText).toContain(`Enter my code ${r.code} when you sign up`);
  });
});

describe('after booking (contract section 6)', () => {
  it('cancelling a request is instant and free', async () => {
    const b = await book(req(await customer('9876543210')));
    expect((await ok('post', `/bookings/${b.ref}/cancel`, { reason: 'Plans changed' })).booking.status).toBe('cancelled');
  });

  it('cancelling a confirmed booking is a request; free more than 2 h before', async () => {
    const b = await book(req(await customer('9876543210')));
    await admin.confirm(b.ref);
    const asked = (await ok('post', `/bookings/${b.ref}/cancel`, {})).booking;
    expect(asked.status).toBe('confirmed');
    expect(asked.openRequest.kind).toBe('cancel');
    expect(asked.openRequest.fee).toBe(0);
    expect(asked.canCancel).toBe(false);
    expect((await admin.approveRequest(b.ref)).status).toBe('cancelled');
    expect((await ok('get', '/me')).lateCancelFeeDue).toBe(0);
  });

  it('late cancel adds ₹100 to the next bill, cleared once paid', async () => {
    const a = await customer('9876543210');
    const b = await book(req(a, { day: mon, start: at(12, 30) }));
    await admin.confirm(b.ref);
    setNow(mon, at(11));
    expect((await ok('post', `/bookings/${b.ref}/cancel`, {})).booking.openRequest.fee).toBe(100);
    await admin.approveRequest(b.ref);
    const next = await completed(req(a, { day: wed }));
    expect(next.bill.lateCancelFee).toBe(100);
    expect(next.bill.total).toBe(549);
    expect((await ok('get', '/me')).lateCancelFeeDue).toBe(0);
  });

  it('customer not available: first time free, then ₹100 (H9)', async () => {
    const a = await customer('9876543210');
    const b1 = await book(req(a));
    await admin.confirm(b1.ref);
    expect((await admin.missed(b1.ref)).status).toBe('missed');
    expect((await ok('get', '/me')).lateCancelFeeDue).toBe(0);
    const b2 = await book(req(a, { day: wed }));
    await admin.confirm(b2.ref);
    await admin.missed(b2.ref);
    expect((await ok('get', '/me')).lateCancelFeeDue).toBe(100);
  });

  it('team offers a time: accept moves and confirms; it expires', async () => {
    const a = await customer('9876543210');
    const b = await book(req(a));
    const offered = await admin.offerTime(b.ref, { date: tue, start: at(13) });
    expect(offered.status).toBe('rescheduleNeeded');
    const accepted = (await ok('post', `/bookings/${b.ref}/offer/accept`)).booking;
    expect(accepted.status).toBe('confirmed');
    expect(accepted.slot.start).toBe('13:00');
    expect(await admin.workerOf(b.ref)).not.toBeNull();

    const b2 = await book(req(a, { day: wed }));
    await admin.offerTime(b2.ref, { date: wed, start: at(14) });
    nowT = new Date(nowT.getTime() + 13 * 3_600_000);
    await expectCode('post', `/bookings/${b2.ref}/offer/accept`, undefined, 'OFFER_EXPIRED');
    expect((await ok('post', `/bookings/${b2.ref}/offer/decline`)).booking.offer).toBeNull();
  });

  it('rain: ₹50 credit, and "covered parking" keeps the wash', async () => {
    const b = await book(req(await customer('9876543210')));
    await admin.confirm(b.ref);
    const r = await admin.rain(b.ref, { date: wed, start: at(9) });
    expect(r.offer?.reason).toBe('rain');
    expect((await ok('get', '/wallet')).balance).toBe(50);
    expect((await ok('post', `/bookings/${b.ref}/keep-as-planned`)).booking.openRequest.kind).toBe('keepAsPlanned');
    const kept = await admin.approveRequest(b.ref);
    expect(kept.status).toBe('confirmed');
    expect(kept.slot.date).toBe(tue);
  });

  it('a change of time is a request the admin approves', async () => {
    const b = await book(req(await customer('9876543210')));
    await admin.confirm(b.ref);
    const asked = (await ok('post', `/bookings/${b.ref}/change-time`, { slot: { date: wed, start: '11:00' } })).booking;
    expect(asked.openRequest).toMatchObject({ kind: 'changeTime', slot: { date: wed, start: '11:00' } });
    const moved = await admin.approveRequest(b.ref);
    expect(moved.status).toBe('confirmed');
    expect(moved.slot).toMatchObject({ date: wed, start: '11:00' });
  });

  it('wrong car size on site needs the customer to accept (H11)', async () => {
    const a = await customer('9876543210');
    const b = await book(req(a));
    await admin.confirm(b.ref);
    const asked = (await admin.carSize(b.ref, 'suv'))!;
    expect(asked.pendingChange.newDurationMinutes).toBe(150);
    expect(asked.pendingChange.newBill.subtotal).toBe(549);
    await expect(admin.start(b.ref)).rejects.toThrow(/accept a change/);
    const accepted = (await ok('post', `/bookings/${b.ref}/changes/${asked.pendingChange.id}/accept`)).booking;
    expect(accepted.car.type).toBe('suv');
    expect(accepted.bill.subtotal).toBe(549);

    const late = await book(req(a, { day: wed, start: at(16) }));
    await admin.confirm(late.ref);
    expect(await admin.carSize(late.ref, 'suv')).toBeNull(); // 4 PM + 2.5 h is past 6 PM
  });

  it('rejecting the new car size cancels with no fee', async () => {
    const b = await book(req(await customer('9876543210')));
    await admin.confirm(b.ref);
    const c = (await admin.carSize(b.ref, 'suv'))!.pendingChange;
    expect((await ok('post', `/bookings/${b.ref}/changes/${c.id}/reject`)).booking.status).toBe('cancelled');
    expect((await ok('get', '/me')).lateCancelFeeDue).toBe(0);
  });

  it('a worker who drops out is replaced; the customer still sees Confirmed (H8)', async () => {
    const b = await book(req(await customer('9876543210')));
    await admin.confirm(b.ref);
    const first = (await admin.workerOf(b.ref))!;
    expect((await admin.workerUnavailable(first, tue)).moved).toEqual([b.ref]);
    expect((await ok('get', `/bookings/${b.ref}`)).booking.status).toBe('confirmed');
    await admin.confirm(b.ref);
    expect(await admin.workerOf(b.ref)).not.toBe(first);
  });

  it('confirm and completion go out on WhatsApp; invoice after completion (H2)', async () => {
    const a = await customer('9876543210');
    const b = await book(req(a));
    await expectCode('get', `/bookings/${b.ref}/invoice`, undefined, 'NOT_FOUND');
    const last = async () => (await AppMessage.find().sort({ _id: -1 }).limit(1).lean())[0];
    await admin.confirm(b.ref);
    expect(await last()).toMatchObject({ template: 'booking_confirmed', phone: '9876543210', status: 'queued' });
    await admin.onTheWay(b.ref);
    await admin.start(b.ref);
    const done = await admin.complete(b.ref);
    expect((await last())?.template).toBe('invoice');
    expect(done.invoice?.number).toBe('CC/26-27/000001');
    expect(done.payment.status).toBe('paid');
    expect((await ok('get', `/bookings/${b.ref}/invoice`)).number).toBe('CC/26-27/000001');
  });

  it('an address used by an upcoming booking can’t be deleted', async () => {
    const a = await customer('9876543210');
    await book(req(a));
    await expectCode('delete', `/addresses/${a}`, undefined, 'CHANGE_NOT_ALLOWED');
  });
});

describe('deleting the account (Play Store rule)', () => {
  it('deletes the profile, addresses and credit; past bookings stay for the accounts', async () => {
    const a = await customer('9876543210');
    await ok('put', '/me', { name: 'Rahul', car: hatch });
    await completed(req(a));
    const ref = (await ok('get', '/bookings?scope=past')).bookings[0].ref;
    expect((await ok('get', '/wallet')).balance).toBeGreaterThan(0);

    expect(await ok('delete', '/me')).toEqual({ deleted: true });
    expect(await AppCustomer.exists({ phone: '9876543210' })).toBeNull();
    expect(await AppAddress.countDocuments({ phone: '9876543210' })).toBe(0);
    expect(await CreditEntry.countDocuments({ phone: '9876543210' })).toBe(0);
    // The job and its invoice stay, hidden from the app.
    const job = await Job.findOne({ 'app.ref': ref }).lean();
    expect(job?.app?.invoice).toBeTruthy();
    expect(job?.app?.accountDeletedAt).toBeTruthy();

    // Logging in again starts an empty account.
    const me = await ok('get', '/me');
    expect(me.name).toBe('');
    expect(me.wallet.balance).toBe(0);
    expect((await ok('get', '/bookings?scope=past')).bookings).toEqual([]);
    expect((await ok('get', '/addresses')).addresses).toEqual([]);
    await expectCode('get', `/bookings/${ref}`, undefined, 'NOT_FOUND');
  });

  it('signing up again doesn’t bring back first-booking offers', async () => {
    const a = await customer('9876543210');
    await completed(req(a, { service: '3m-wax-exterior', coupon: 'FIRST100' }));
    await ok('delete', '/me');
    const b = await customer('9876543210');
    expect((await quote(req(b, { coupon: 'FIRST50', day: wed }))).coupon.reason).toBe('Only for a first booking');
    expect((await ok('get', '/me')).canAddFriendCode).toBe(false);
  });

  it('is refused while a booking is coming up', async () => {
    const a = await customer('9876543210');
    await book(req(a));
    const e = await expectCode('delete', '/me', undefined, 'CHANGE_NOT_ALLOWED');
    expect(e.message).toContain('Cancel it first');
    expect(await AppCustomer.exists({ phone: '9876543210' })).toBeTruthy();
  });

  it('a friend’s reward doesn’t go to a deleted account', async () => {
    await customer('9000000001');
    const code = (await ok('get', '/me')).referralCode;
    const b = await customer('9000000002');
    await ok('put', '/me', { referralCode: code });
    signIn('9000000001');
    await ok('delete', '/me');
    signIn('9000000002');
    await completed(req(b));
    expect(await CreditEntry.countDocuments({ phone: '9000000001' })).toBe(0);
  });
});

describe('monthly plans (J5)', () => {
  it('first visit carries the plan price; later visits are ₹0', async () => {
    const a = await customer('9876543210');
    const bought = await ok('post', '/plans', {
      clientRef: 'PL-1',
      planId: 'monthly-3',
      car: hatch,
      addressId: a,
      firstVisit: { date: tue, start: '09:00' },
    });
    expect(bought.booking.bill.total).toBe(1399);
    expect(bought.plan.status).toBe('pendingFirstVisit');

    await admin.confirm(bought.booking.ref);
    await admin.onTheWay(bought.booking.ref);
    await admin.start(bought.booking.ref);
    await admin.complete(bought.booking.ref);
    const plan = (await ok('get', '/plans')).plans[0];
    expect(plan.status).toBe('active');
    expect(plan.endsOn).toBe('2026-12-23');

    const v2 = await book(req(a, { day: wed, planId: plan.id }));
    expect(v2.bill.total).toBe(0);
    expect(v2.plan.visitNumber).toBe(2);
    await admin.confirm(v2.ref);
    const v3 = await book(req(a, { day: sat, planId: plan.id }));
    await admin.confirm(v3.ref);
    await expectCode('post', '/bookings', req(a, { day: '2026-11-30', planId: plan.id }), 'PLAN_NOT_USABLE');

    await admin.rain(v2.ref, { date: '2026-11-26', start: at(9) });
    expect((await ok('get', '/plans')).plans[0].endsOn).toBe('2026-12-30');
  });

  it('bucket plan only where the admin enabled it', async () => {
    const a = await customer('9876543210', { pincode: '110092' });
    await expectCode(
      'post',
      '/plans',
      { clientRef: 'PL-2', planId: 'monthly-bucket', car: hatch, addressId: a, firstVisit: { date: tue, start: '09:00' } },
      'NOT_COVERED'
    );
  });
});

describe('dev logins need an explicit staging server', () => {
  it('a server with no NODE_ENV (like Render) refuses dev tokens unless APP_ENV=staging', async () => {
    const old = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      expect((await call('get', '/me')).status).toBe(401);
      process.env.APP_ENV = 'staging';
      expect((await call('get', '/me')).status).toBe(200);
    } finally {
      delete process.env.APP_ENV;
      process.env.NODE_ENV = old;
    }
  });
});
