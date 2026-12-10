// The admin's App customers page (/api/app-admin/customers): list, search,
// counts, one customer's detail, and admins only. Local throw-away database.

process.env.APP_AUTH_DEV = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-the-admin-api-0123456789abcdef';

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import { AppAddress, AppCustomer, CreditEntry } from '../../src/app/models/customer';
import { appAdminRouter } from '../../src/app/adminRoutes';
import { istDate, setClockForTests } from '../../src/app/time';

useTestDb();

const server = express().use(express.json()).use('/api/app-admin', appAdminRouter());
let adminToken = '';
let workerToken = '';

const get = (path: string, token = adminToken) =>
  request(server).get(`/api/app-admin${path}`).set('Authorization', `Bearer ${token}`);

const appJob = (phone: string, ref: string, date: string, status: string, total: number, deleted = false) =>
  Job.create({
    title: 'Full wash',
    company: 'CleanCruisers',
    clientName: 'x',
    clientPhone: phone,
    date,
    status,
    source: 'app',
    app: {
      ref,
      phone,
      serviceId: 'wash-full',
      carType: 'hatchback',
      startMinute: 540,
      durationMinutes: 60,
      address: { line: 'B-12, Janakpuri' },
      bill: { total },
      accountDeletedAt: deleted ? new Date() : null,
    },
  });

beforeEach(async () => {
  setClockForTests(() => istDate('2026-11-23', 600));
  const a = await User.create({ name: 'Owner', email: 'owner@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  adminToken = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
  const w = await User.create({ name: 'Worker', email: 'w@test.invalid', password: 'x', role: 'worker', company: 'CleanCruisers', phone: '9000000008' });
  workerToken = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);

  setClockForTests(() => istDate('2026-11-01', 600));
  await AppCustomer.create({ phone: '9811111111', name: 'Asha Verma', referralCode: 'ASHA11', car: { type: 'sedan', model: 'City' } });
  setClockForTests(() => istDate('2026-11-22', 600));
  await AppCustomer.create({ phone: '9822222222', name: 'Ravi Kumar', referralCode: 'RAVI22', referredBy: '9811111111' });
  await AppCustomer.create({ phone: '7033333333', name: '', referralCode: 'NEW333' });
  setClockForTests(() => istDate('2026-11-23', 600));

  await AppAddress.create({ phone: '9811111111', flat: 'B-12', area: 'Pocket C, Janakpuri', line: 'B-12, Pocket C, Janakpuri', isDefault: true });
  await appJob('9811111111', 'CC-AAA1', '2026-11-10', 'completed', 449);
  await appJob('9811111111', 'CC-AAA2', '2026-11-25', 'accepted', 599);
  await appJob('9822222222', 'CC-OLD1', '2026-11-12', 'completed', 449, true); // a deleted account's job
  await CreditEntry.create({ phone: '9811111111', amount: 50, kind: 'referral', note: 'Ravi joined', expiresOn: '2027-02-01', remaining: 50 });
});

test('lists customers, newest first, with bookings, credit and counts', async () => {
  const res = await get('/customers');
  expect(res.status).toBe(200);
  expect(res.body.customers.map((c: { phone: string }) => c.phone)).toEqual(['7033333333', '9822222222', '9811111111']);
  const asha = res.body.customers[2];
  expect(asha).toMatchObject({
    name: 'Asha Verma',
    car: { type: 'sedan', model: 'City' },
    bookings: 2,
    completed: 1,
    lastBookingDate: '2026-11-25',
    credit: 50,
    referredBy: null,
  });
  // A deleted account's old job doesn't count for the new account.
  expect(res.body.customers[1]).toMatchObject({ bookings: 0, referredBy: '9811111111' });
  expect(res.body.stats).toEqual({ all: 3, joinedThisWeek: 2, booked: 1 });
  expect(res.body.total).toBe(3);
});

test('searches by name or by part of the number', async () => {
  const byName = await get('/customers?q=ravi');
  expect(byName.body.customers.map((c: { phone: string }) => c.phone)).toEqual(['9822222222']);
  for (const q of ['+91 98111', '98111', '919811111111', '+919811111111']) {
    const byPhone = await get(`/customers?q=${encodeURIComponent(q)}`);
    expect(byPhone.body.customers.map((c: { phone: string }) => c.phone)).toEqual(['9811111111']);
  }
  const odd = await get(`/customers?q=${encodeURIComponent('(.*')}`);
  expect(odd.status).toBe(200);
  expect(odd.body.customers).toEqual([]);
});

test("one customer's detail: addresses, bookings, credit, referrals", async () => {
  const res = await get('/customers/9811111111');
  expect(res.status).toBe(200);
  expect(res.body.customer).toMatchObject({ name: 'Asha Verma', referralCode: 'ASHA11', credit: 50, noShows: 0 });
  expect(res.body.addresses).toEqual([expect.objectContaining({ line: 'B-12, Pocket C, Janakpuri', isDefault: true })]);
  expect(res.body.bookings.map((b: { ref: string; status: string; total: number }) => [b.ref, b.status, b.total])).toEqual([
    ['CC-AAA2', 'requested', 599],
    ['CC-AAA1', 'completed', 449],
  ]);
  expect(res.body.credit).toEqual([expect.objectContaining({ kind: 'referral', amount: 50 })]);
  expect(res.body.referred).toEqual([expect.objectContaining({ phone: '9822222222', name: 'Ravi Kumar' })]);
});

test('unknown or malformed number: not found', async () => {
  expect((await get('/customers/9899999999')).status).toBe(404);
  expect((await get('/customers/abc')).status).toBe(404);
});

test('workers and logged-out users are refused', async () => {
  expect((await get('/customers', workerToken)).status).toBe(403);
  expect((await request(server).get('/api/app-admin/customers')).status).toBe(401);
});
