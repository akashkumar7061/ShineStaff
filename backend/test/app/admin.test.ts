// S3: the admin side of the customer app (/api/app-admin): Inbox, one-tap
// Confirm with a suggested worker, customer requests, phone bookings,
// catalog, coupons and app settings. Local throw-away database.
//
// Clock: Monday 23 Nov 2026, 10:00 IST. Bookings are for Tuesday (worker 1 is off).

process.env.APP_AUTH_DEV = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-the-admin-api-0123456789abcdef';

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import Leave from '../../src/models/Leave';
import { AppMessage } from '../../src/app/models/customer';
import * as adminSvc from '../../src/app/services/admin';
import Settings from '../../src/models/Settings';
import { clearDistanceCacheForTests } from '../../src/app/services/distance';
import { appRouter } from '../../src/app/routes';
import { appAdminRouter } from '../../src/app/adminRoutes';
import { AdminAlert, setAdminAlertSender } from '../../src/app/notify';
import { istDate, setClockForTests } from '../../src/app/time';
import { seedAppData } from '../../src/app/seed/seedAppData';
import { AppSettings } from '../../src/app/models/AppSettings';
import WhatsAppSetting from '../../src/models/WhatsAppSetting';
import { remindWaitingItems } from '../../src/app/inboxReminders';

useTestDb();

const tue = '2026-11-24';
const server = express().use(express.json()).use('/api/app/v1', appRouter()).use('/api/app-admin', appAdminRouter());

let adminToken = '';
let workerToken = '';
const workers: Record<string, string> = {};
let alerts: AdminAlert[] = [];
let phone = '9876543210';

const app = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) =>
  request(server)[method](`/api/app/v1${path}`).set('Authorization', `Bearer dev:${phone}`).send(body);
const adm = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object, token = adminToken) =>
  request(server)[method](`/api/app-admin${path}`).set('Authorization', `Bearer ${token}`).send(body);

const customer = async (p: string, pin?: { lat: number; lng: number }) => {
  phone = p;
  const res = await app('post', '/addresses', {
    flat: 'B-12',
    building: `Tower ${p.slice(-2)}`,
    area: 'Pocket C, Janakpuri',
    pincode: '110058',
    ...(pin ? { pin: { ...pin, source: 'gps' } } : {}),
  });
  return res.body.id as string;
};
const req = (addressId: string, start = '09:00', extra: object = {}) => ({
  serviceId: 'wash-full',
  car: { type: 'hatchback', model: 'Swift' },
  slot: { date: tue, start },
  addressId,
  ...extra,
});
const book = async (addressId: string, start = '09:00') => {
  const res = await app('post', '/bookings', req(addressId, start));
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.booking;
};

beforeEach(async () => {
  setClockForTests(() => istDate('2026-11-23', 600));
  setAdminAlertSender((a) => {
    alerts.push(a);
  });
  alerts = [];
  phone = '9876543210';
  await seedAppData();
  const a = await User.create({ name: 'Owner', email: 'owner@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  adminToken = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
  const team: Array<[string, 'CleanCruisers' | 'Both', string, { lat: number; lng: number }]> = [
    ['w1', 'CleanCruisers', 'Tuesday', { lat: 28.62, lng: 77.08 }],
    ['w2', 'CleanCruisers', 'Wednesday', { lat: 28.7, lng: 77.2 }], // ~14 km from Janakpuri
    ['w3', 'CleanCruisers', 'Thursday', { lat: 28.63, lng: 77.09 }], // ~1.5 km
    ['w4', 'Both', 'Friday', { lat: 28.45, lng: 77.5 }], // ~45 km
    ['w5', 'Both', 'Monday', { lat: 28.66, lng: 77.15 }],
  ];
  for (const [id, company, off, home] of team) {
    const u = await User.create({
      name: `Worker ${id}`,
      email: `${id}@test.invalid`,
      password: 'x',
      role: 'worker',
      company,
      phone: '9000000000',
      weeklyHoliday: off,
      homeLocation: { address: '', ...home },
    });
    workers[id] = String(u._id);
  }
  workerToken = jwt.sign({ id: workers.w2 }, process.env.JWT_SECRET!);
});

afterAll(() => {
  setClockForTests(null);
  setAdminAlertSender(null);
});

describe('admin login', () => {
  it('only admins can use it', async () => {
    expect((await request(server).get('/api/app-admin/inbox')).status).toBe(401);
    expect((await adm('get', '/inbox', undefined, workerToken)).status).toBe(403);
    expect((await adm('get', '/inbox')).status).toBe(200);
  });
});

describe('Inbox and one-tap Confirm (G1, G2)', () => {
  it('a new request alerts the admin, shows in the Inbox and leaves it once confirmed', async () => {
    const b = await book(await customer('9876543210', { lat: 28.6219, lng: 77.0878 }));
    expect(alerts.map((a) => a.type)).toEqual(['APP_REQUEST']);
    expect(alerts[0].message).not.toContain('9876543210');

    const inbox = (await adm('get', '/inbox')).body.items;
    expect(inbox).toHaveLength(1);
    expect(inbox[0].kind).toBe('newRequest');
    expect(inbox[0].booking).toMatchObject({ ref: b.ref, phone: '9876543210', firstBooking: true, overdue: false, waitingMinutes: 0 });
    expect(inbox[0].booking.mapUrl).toContain('28.6219');

    const confirmed = (await adm('post', `/bookings/${b.ref}/confirm`)).body.booking;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.workerName).toBe('Worker w3'); // nearest home
    expect((await adm('get', '/inbox/count')).body.count).toBe(0);
  });

  it('worker options: free ones first, nearest first, far legs flagged', async () => {
    const b = await book(await customer('9876543210', { lat: 28.6219, lng: 77.0878 }));
    const opts = (await adm('get', `/bookings/${b.ref}/workers`)).body.workers;
    expect(opts.map((o: { name: string }) => o.name)).toEqual(['Worker w3', 'Worker w5', 'Worker w2', 'Worker w4']);
    expect(opts[0]).toMatchObject({ fits: true, from: 'home', overLimit: false });
    expect(opts[3].overLimit).toBe(true);
  });

  it('the admin can pick another worker; a busy one is refused', async () => {
    const b1 = await book(await customer('9000000001'));
    await adm('post', `/bookings/${b1.ref}/confirm`, { workerId: workers.w4 });
    expect((await Job.findOne({ 'app.ref': b1.ref }).lean())?.workerId?.toString()).toBe(workers.w4);

    const b2 = await book(await customer('9000000002'));
    const busy = await adm('post', `/bookings/${b2.ref}/confirm`, { workerId: workers.w4 });
    expect(busy.status).toBe(409);
    expect(busy.body.message).toBe('That worker is not free for this job');
  });

  it('the next free times are offered in one tap', async () => {
    const b = await book(await customer('9876543210'));
    const slots = (await adm('get', `/bookings/${b.ref}/free-slots`)).body.slots;
    expect(slots).toHaveLength(3);
    const offered = await adm('post', `/bookings/${b.ref}/offer-time`, { slot: slots[1], reason: 'noWorker' });
    expect(offered.body.booking.status).toBe('rescheduleNeeded');
  });

  it('turning down a request needs a reason the customer sees', async () => {
    const b = await book(await customer('9876543210'));
    expect((await adm('post', `/bookings/${b.ref}/reject`, { reason: ' ' })).status).toBe(409);
    const r = await adm('post', `/bookings/${b.ref}/reject`, { reason: 'Fully booked that day' });
    expect(r.body.booking).toMatchObject({ status: 'unableToServe', statusNote: 'Fully booked that day' });
  });
});

describe('customer requests are one tap too (G3)', () => {
  it('a cancel request shows the fee and is approved in one tap', async () => {
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/confirm`);
    await app('post', `/bookings/${b.ref}/cancel`, { reason: 'Plans changed' });
    expect(alerts.map((a) => a.type)).toEqual(['APP_REQUEST', 'APP_CUSTOMER_REQUEST']);
    const item = (await adm('get', '/inbox')).body.items[0];
    expect(item.kind).toBe('customerRequest');
    expect(item.booking.openRequest).toMatchObject({ kind: 'cancel', reason: 'Plans changed', fee: 0 });
    const done = await adm('post', `/bookings/${b.ref}/approve-request`);
    expect(done.body.booking.status).toBe('cancelled');
  });

  it('declining a request sends a message to the customer', async () => {
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/confirm`);
    await app('post', `/bookings/${b.ref}/change-time`, { slot: { date: '2026-11-25', start: '11:00' } });
    await adm('post', `/bookings/${b.ref}/decline-request`, { message: 'Sorry, that day is full.' });
    const seen = (await app('get', `/bookings/${b.ref}`)).body.booking;
    expect(seen).toMatchObject({ status: 'confirmed', openRequest: null, teamMessage: 'Sorry, that day is full.' });
  });

  it('a worker who drops out puts the job back in the Inbox', async () => {
    const b = await book(await customer('9876543210'));
    const c = (await adm('post', `/bookings/${b.ref}/confirm`)).body.booking;
    await adm('post', `/workers/${c.workerId}/unavailable`, { date: tue });
    const item = (await adm('get', '/inbox')).body.items[0];
    expect(item.kind).toBe('reassign');
    const again = (await adm('post', `/bookings/${b.ref}/confirm`)).body.booking;
    expect(again.workerId).not.toBe(c.workerId);
  });
});

describe('WhatsApp by hand while sending is in test mode', () => {
  // No Meta setup yet: the panel opens WhatsApp with the customer's message typed.
  it('each decision returns the customer’s message for the admin to send', async () => {
    const b = await book(await customer('9876543210'));
    const c = await adm('post', `/bookings/${b.ref}/confirm`);
    expect(c.body.whatsapp).toEqual({
      phone: '919876543210',
      text: expect.stringContaining(`*Booking confirmed*\n\nExterior + Interior Wash`),
    });

    const b2 = await book(await customer('9876500001'), '11:00');
    const slots = (await adm('get', `/bookings/${b2.ref}/free-slots`)).body.slots;
    const o = await adm('post', `/bookings/${b2.ref}/offer-time`, { slot: slots[0], reason: 'noWorker' });
    expect(o.body.whatsapp.phone).toBe('919876500001');
    expect(c.body.whatsapp.text).toContain(`Booking ID: ${b.ref}`);
    expect(o.body.whatsapp.text).toContain('our team can come on');

    const b3 = await book(await customer('9876500002'), '13:00');
    const r = await adm('post', `/bookings/${b3.ref}/reject`, { reason: 'Fully booked that day' });
    expect(r.body.whatsapp).toEqual({
      phone: '919876500002',
      text: `*Update on your booking ${b3.ref}*\n\nFully booked that day\n\n– Team CleanCruisers`,
    });
  });

  it('nothing to send by hand once the server sends WhatsApp itself', async () => {
    await WhatsAppSetting.updateOne({ settingId: 'global' }, { $set: { useMockApi: false } }, { upsert: true });
    const b = await book(await customer('9876543210'));
    const c = await adm('post', `/bookings/${b.ref}/confirm`);
    expect(c.body.booking.status).toBe('confirmed');
    expect(c.body.whatsapp).toBeNull();
  });

  it('an action that tells the customer nothing returns nothing', async () => {
    const b = await book(await customer('9876543210'));
    const r = await adm('post', `/bookings/${b.ref}/message`, { text: 'Note for the app only', whatsapp: false });
    expect(r.body.whatsapp).toBeNull();
  });
});

describe('Inbox reminders: nothing waits unnoticed', () => {
  const at = (day: string, minute: number) => setClockForTests(() => istDate(day, minute));
  const reminders = () => alerts.filter((a) => a.type === 'APP_REMINDER');

  it('a request nobody handles is alerted again every 15 min, 4 times at most', async () => {
    const b = await book(await customer('9876543210'));
    await remindWaitingItems(); // 10:00, first seen
    at('2026-11-23', 614);
    await remindWaitingItems();
    expect(reminders()).toHaveLength(0);
    at('2026-11-23', 616);
    await remindWaitingItems();
    expect(reminders()).toEqual([{ type: 'APP_REMINDER', ref: b.ref, message: `Still waiting 16 min: new booking ${b.ref}` }]);
    await remindWaitingItems(); // same minute: not again
    expect(reminders()).toHaveLength(1);
    for (const m of [631, 646, 661, 676, 691]) {
      at('2026-11-23', m);
      await remindWaitingItems();
    }
    expect(reminders()).toHaveLength(4);
  });

  it('a handled request is not reminded', async () => {
    const b = await book(await customer('9876543210'));
    await remindWaitingItems();
    await adm('post', `/bookings/${b.ref}/confirm`);
    at('2026-11-23', 640);
    await remindWaitingItems();
    expect(reminders()).toHaveLength(0);
  });

  it('no reminders outside working hours; the first one comes in the morning', async () => {
    at('2026-11-23', 19 * 60);
    const b = await book(await customer('9876543210'));
    await remindWaitingItems();
    at('2026-11-23', 22 * 60);
    await remindWaitingItems();
    expect(reminders()).toHaveLength(0);
    at('2026-11-24', 8 * 60);
    await remindWaitingItems(); // first seen in working hours
    at('2026-11-24', 8 * 60 + 15);
    await remindWaitingItems();
    expect(reminders().map((r) => r.ref)).toEqual([b.ref]);
  });

  it('a new customer request on the same booking starts its own reminders', async () => {
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/confirm`);
    await app('post', `/bookings/${b.ref}/cancel`, { reason: 'Plans changed' });
    await remindWaitingItems();
    at('2026-11-23', 616);
    await remindWaitingItems();
    expect(reminders()[0].message).toContain(`customer request ${b.ref}`);
  });
});

describe('phone bookings', () => {
  it('same prices and capacity; the customer sees it in the app', async () => {
    const res = await adm('post', '/phone-bookings', {
      phone: '9811100000',
      name: 'Asha',
      serviceId: 'wash-full',
      car: { type: 'sedan', model: 'City' },
      slot: { date: tue, start: '10:00' },
      address: { flat: '7', area: 'Rajouri Garden', pincode: '110027' },
      confirmNow: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.booking).toMatchObject({ status: 'confirmed', customerName: 'Asha' });
    expect(res.body.booking.bill.total).toBe(499);
    expect(alerts).toEqual([]);
    phone = '9811100000';
    const mine = (await app('get', '/bookings?scope=upcoming')).body.bookings;
    expect(mine).toHaveLength(1);
    expect(mine[0].history[0].note).toBe('Booked with the team on the phone');
    expect((await app('get', '/me')).body.isFirstBooking).toBe(false);
  });

  it('a full time is refused with other times', async () => {
    for (const p of ['9000000001', '9000000002', '9000000003', '9000000004']) await book(await customer(p));
    const res = await adm('post', '/phone-bookings', {
      phone: '9811100000',
      name: 'Asha',
      serviceId: 'wash-full',
      car: { type: 'hatchback', model: '' },
      slot: { date: tue, start: '09:00' },
      address: { flat: '7', area: 'Rajouri Garden', pincode: '110027' },
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SLOT_TAKEN');
    expect(res.body.details.alternatives.length).toBeGreaterThan(0);
  });
});

describe('catalog, coupons and settings', () => {
  it('a new price reaches the app at once', async () => {
    const before = (await request(server).get('/api/app/v1/config')).body.catalogVersion;
    const cat = (await adm('get', '/catalog')).body;
    expect(cat.services[0].materialCost).toBe(60); // admin sees costs
    const prices = { hatchback: 499, sedan: 549, suv: 599, luxury: 599 };
    expect((await adm('put', '/catalog/services/wash-full', { prices })).status).toBe(200);
    expect((await request(server).get('/api/app/v1/config')).body.catalogVersion).not.toBe(before);
    const a = await customer('9876543210');
    expect((await app('post', '/quote', req(a))).body.quote.bill.subtotal).toBe(499);
    expect((await adm('put', '/catalog/services/wash-full', { prices: { ...prices, suv: -1 } })).status).toBe(409);
  });

  it('a switched-off service can’t be booked', async () => {
    await adm('put', '/catalog/services/wash-full', { active: false });
    const a = await customer('9876543210');
    expect((await app('post', '/bookings', req(a))).body.error.code).toBe('INVALID_INPUT');
  });

  it('coupons: create, use count, pause', async () => {
    const made = await adm('post', '/coupons', { code: 'diwali75', title: 'Diwali offer', flatOff: 75, minBill: 449 });
    expect(made.body.coupon.code).toBe('DIWALI75');
    expect((await adm('post', '/coupons', { code: 'DIWALI75', title: 'x', flatOff: 1 })).status).toBe(409);
    const offers = (await request(server).get('/api/app/v1/offers')).body.offers;
    expect(offers.map((o: { code: string }) => o.code)).toContain('DIWALI75');

    const a = await customer('9876543210');
    await app('post', '/bookings', req(a, '09:00', { couponCode: 'DIWALI75' }));
    const list = (await adm('get', '/coupons')).body.coupons;
    expect(list.find((c: { code: string }) => c.code === 'DIWALI75').uses).toBe(1);

    await adm('put', '/coupons/DIWALI75', { active: false });
    phone = '9000000001';
    const a2 = await customer('9000000001');
    expect((await app('post', '/quote', req(a2, '09:00', { couponCode: 'DIWALI75' }))).body.quote.coupon.reason).toBe('This offer has ended');
  });

  it('settings are checked before saving', async () => {
    expect((await adm('put', '/settings', { pendingLimit: 3, gstin: '07AABCC1234D1Z5' })).status).toBe(200);
    expect((await AppSettings.findOne({ settingsId: 'app' }).lean())?.pendingLimit).toBe(3);
    expect((await adm('put', '/settings', { open: 1200 })).body.message).toBe('Opening time must be before closing time');
    expect((await adm('put', '/settings', { gstin: 'abc' })).status).toBe(409);
    expect((await adm('put', '/settings', { coveredPincodePrefixes: ['110', 'x'] })).status).toBe(409);
  });

  it('closed days: close and reopen', async () => {
    await adm('post', '/closed-days', { date: tue, reason: 'Diwali' });
    const a = await customer('9876543210');
    expect((await app('get', `/availability?serviceId=wash-full&car=hatchback&date=${tue}`)).body.closedReason).toBe('Diwali');
    expect((await adm('delete', `/closed-days/${tue}`)).body.days).toEqual([]);
    expect((await app('post', '/bookings', req(a))).status).toBe(201);
  });

  it('goodwill credit reaches the wallet', async () => {
    await customer('9876543210');
    await adm('post', '/goodwill', { phone: '9876543210', amount: 100, reason: 'Late arrival' });
    expect((await app('get', '/wallet')).body.balance).toBe(100);
  });
});

describe('a worker can’t come (G4)', () => {
  it('confirmed jobs go back to the Inbox; jobs under way and ShineStaff jobs are reported', async () => {
    const b1 = await book(await customer('9000000001'), '09:00');
    await adm('post', `/bookings/${b1.ref}/confirm`, { workerId: workers.w3 });
    const b2 = await book(await customer('9000000002'), '13:00');
    await adm('post', `/bookings/${b2.ref}/confirm`, { workerId: workers.w3 });
    await Job.updateOne({ 'app.ref': b2.ref }, { $set: { status: 'on_the_way' } });
    await Job.create({
      title: 'Sofa cleaning', company: 'SofaShine', workerId: workers.w3, clientName: 'x', clientPhone: '9000099999',
      date: tue, timeSlot: '04:00 PM - 05:00 PM', status: 'pending',
    });

    const r = await adm('post', `/workers/${workers.w3}/unavailable`, { date: tue, reason: 'Fever' });
    expect(r.body).toEqual({ moved: [b1.ref], inProgress: [b2.ref], otherJobs: 1 });
    const kinds = (await adm('get', '/inbox')).body.items.map((i: { kind: string; booking: { ref: string } }) => [i.kind, i.booking.ref]);
    expect(kinds).toContainEqual(['reassign', b1.ref]);

    // Marking the same day again adds no second leave.
    await adm('post', `/workers/${workers.w3}/unavailable`, { date: tue });
    expect(await Leave.countDocuments({ workerId: workers.w3 })).toBe(1);
  });

  it('only for workers', async () => {
    const owner = await User.findOne({ role: 'admin' }).lean();
    const r = await adm('post', `/workers/${owner!._id}/unavailable`, { date: tue });
    expect(r.status).toBe(409);
    expect(r.body.message).toBe('Worker not found');
  });
});

describe('road distance for the suggested worker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearDistanceCacheForTests();
  });

  it('without a Maps key: straight line; with one: Google’s driving distance', async () => {
    const b = await book(await customer('9876543210', { lat: 28.6219, lng: 77.0878 }));
    const first = (await adm('get', `/bookings/${b.ref}/workers`)).body.workers[0];
    expect(first).toMatchObject({ name: 'Worker w3', road: false, km: 0.9 });

    await Settings.create({ settingsId: 'global', googleMapsApiKey: 'test-maps-key-0123456789' });
    const calls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ status: 'OK', rows: [{ elements: [{ status: 'OK', distance: { value: 2340 } }] }] }));
    });
    const opts = (await adm('get', `/bookings/${b.ref}/workers`)).body.workers;
    expect(opts[0]).toMatchObject({ road: true, km: 2.3 });
    expect(calls[0]).toContain('maps.googleapis.com/maps/api/distancematrix');
    const n = calls.length;
    await adm('get', `/bookings/${b.ref}/workers`);
    expect(calls.length).toBe(n); // cached
  });
});

describe('App Day Board (G4, G6)', () => {
  it('per worker, unassigned, late, rain and the end-of-day money', async () => {
    const mon = '2026-11-23';
    const b1 = await book(await customer('9000000001'), '09:00');
    await adm('post', `/bookings/${b1.ref}/confirm`, { workerId: workers.w3 });
    const b2 = await book(await customer('9000000002'), '13:00'); // not confirmed yet

    const day = (await adm('get', `/day?date=${tue}`)).body;
    const w3 = day.workers.find((w: { name: string }) => w.name === 'Worker w3');
    expect(w3.jobs.map((j: { ref: string }) => j.ref)).toEqual([b1.ref]);
    expect(w3.jobs[0]).toMatchObject({ start: 540, end: 660, appStatus: 'confirmed', covered: false });
    expect(day.workers.find((w: { name: string }) => w.name === 'Worker w1').off).toBe('weekly off');
    expect(day.unassigned.map((j: { ref: string }) => j.ref)).toEqual([b2.ref]);
    expect(day.rainCandidates.map((j: { ref: string }) => j.ref)).toEqual([b1.ref]);

    // Rain: the next free time is offered and the customer gets rain credit.
    const rained = (await adm('post', '/day/rain', { refs: [b1.ref] })).body;
    expect(rained.done[0].ref).toBe(b1.ref);
    phone = '9000000001';
    expect((await app('get', `/bookings/${b1.ref}`)).body.booking.offer.reason).toBe('rain');
    expect((await app('get', '/wallet')).body.balance).toBe(50);

    // Today: a late start, then the job done and paid by UPI.
    const a3 = await customer('9000000003');
    const b3 = (await app('post', '/bookings', { ...req(a3, '12:00'), slot: { date: mon, start: '12:00' } })).body.booking;
    await adm('post', `/bookings/${b3.ref}/confirm`);
    setClockForTests(() => istDate(mon, 12 * 60 + 30));
    expect((await adm('get', `/day?date=${mon}`)).body.late.map((j: { ref: string }) => j.ref)).toEqual([b3.ref]);
    await adminSvc.onTheWay(b3.ref);
    await adminSvc.start(b3.ref);
    await adminSvc.complete(b3.ref, 'upi');
    const eod = (await adm('get', `/day?date=${mon}`)).body.endOfDay;
    expect(eod).toMatchObject({ completed: 1, upi: 449, cash: 0, unpaid: [], tomorrowWaiting: 1 });
  });
});

describe('message templates (G5)', () => {
  it('ready texts come with the settings and can be edited; bad ones are refused', async () => {
    const t = (await adm('get', '/settings')).body.settings.messageTemplates;
    expect(t.map((x: { kind: string }) => x.kind)).toEqual(expect.arrayContaining(['reject', 'decline', 'late', 'rain', 'general']));
    const edited = [...t, { kind: 'late', label: 'Traffic', text: 'Stuck in traffic, about 30 minutes late for {time}.' }];
    expect((await adm('put', '/settings', { messageTemplates: edited })).status).toBe(200);
    expect((await adm('get', '/settings')).body.settings.messageTemplates.at(-1)).toMatchObject({ kind: 'late', label: 'Traffic' });
    const bad = await adm('put', '/settings', { messageTemplates: [{ kind: 'late', label: 'x', text: '' }] });
    expect(bad.status).toBe(409);
  });

  it('a message from the team shows on the booking and goes on WhatsApp', async () => {
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/confirm`);
    const r = await adm('post', `/bookings/${b.ref}/message`, { text: 'Our expert is running about 20 minutes\nlate for your 9:00 AM wash.' });
    expect(r.status).toBe(200);
    const seen = (await app('get', `/bookings/${b.ref}`)).body.booking;
    expect(seen.teamMessage).toBe('Our expert is running about 20 minutes late for your 9:00 AM wash.');
    expect(seen.history.at(-1).note).toBe(seen.teamMessage);
    const m = (await AppMessage.find({ template: 'team_message' }).lean())[0];
    expect(m.params).toEqual([b.ref, seen.teamMessage]);
    expect((await adm('post', `/bookings/${b.ref}/message`, { text: '  ' })).status).toBe(409);
  });

  it('rain uses the rain template, filled in', async () => {
    const t = (await adm('get', '/settings')).body.settings.messageTemplates.map((x: { kind: string; text: string }) =>
      x.kind === 'rain' ? { ...x, text: 'Baarish ho rahi hai on {day}, {name}. Covered parking?' } : x
    );
    await adm('put', '/settings', { messageTemplates: t });
    phone = '9876543210';
    await app('put', '/me', { name: 'Rahul' });
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/confirm`);
    const slot = (await adm('get', `/bookings/${b.ref}/free-slots`)).body.slots[0];
    await adm('post', `/bookings/${b.ref}/rain`, { slot });
    expect((await app('get', `/bookings/${b.ref}`)).body.booking.teamMessage).toBe('Baarish ho rahi hai on Tue, 24 Nov, Rahul. Covered parking?');
  });

  it('turning down a booking also goes on WhatsApp', async () => {
    const b = await book(await customer('9876543210'));
    await adm('post', `/bookings/${b.ref}/reject`, { reason: 'Sorry, we are fully booked at that time.' });
    expect((await AppMessage.findOne({ template: 'team_message' }).lean())?.params).toEqual([b.ref, 'Sorry, we are fully booked at that time.']);
  });
});
