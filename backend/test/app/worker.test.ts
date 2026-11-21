// S4: the worker side of customer-app jobs. ShineStaff's own worker routes
// (/api/jobs: start, complete, cancel, reject) apply the app's rules, and
// /api/app-worker adds On the way, Customer not available and Car size.
// Photos, push, WhatsApp, mail and sockets are stubbed; local throw-away DB.

process.env.APP_AUTH_DEV = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-the-worker-api-0123456789abcdef';

jest.mock('../../src/index', () => ({ getIO: () => null }));
jest.mock('../../src/config/cloudinary', () => ({
  uploadToCloudinary: async () => 'https://example.invalid/photo.jpg',
  saveLocally: () => '/uploads/photo.jpg',
}));
jest.mock('../../src/utils/push', () => ({ sendPushNotification: async () => {}, sendPushToAdmins: async () => {} }));
jest.mock('../../src/utils/whatsapp', () => ({ sendWhatsAppAlert: async () => {} }));
jest.mock('../../src/utils/whatsappHelper', () => ({ syncCustomerAndScheduleReminder: async () => {} }));
jest.mock('../../src/config/mailer', () => ({ sendMail: async () => {} }));

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import jobRoutes from '../../src/routes/jobRoutes';
import { appRouter } from '../../src/app/routes';
import { appAdminRouter } from '../../src/app/adminRoutes';
import { appWorkerRouter } from '../../src/app/workerRoutes';
import { setWorkerAlertSender } from '../../src/app/notify';
import { istDate, setClockForTests } from '../../src/app/time';
import { seedAppData } from '../../src/app/seed/seedAppData';
import { AppMessage } from '../../src/app/models/customer';

useTestDb();

const tue = '2026-11-24';
const server = express()
  .use(express.json({ limit: '5mb' }))
  .use('/api/jobs', jobRoutes)
  .use('/api/app/v1', appRouter())
  .use('/api/app-admin', appAdminRouter())
  .use('/api/app-worker', appWorkerRouter());

const PHOTO = `data:image/jpeg;base64,${'A'.repeat(200)}`;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
let workerAlerts: string[] = [];
let phone = '9876543210';

const app = (method: 'get' | 'post' | 'put', path: string, body?: object) =>
  request(server)[method](`/api/app/v1${path}`).set('Authorization', `Bearer dev:${phone}`).send(body);
const as = (who: string, method: 'get' | 'post' | 'put', path: string, body?: object) =>
  request(server)[method](path).set('Authorization', `Bearer ${tokens[who]}`).send(body);

/** A confirmed app booking for Tuesday 9:00; returns its ref, job id and worker. */
const confirmedBooking = async (start = '09:00') => {
  phone = '9876543210';
  const a = await app('post', '/addresses', { flat: 'B-12', area: 'Pocket C, Janakpuri', pincode: '110058' });
  const b = (await app('post', '/bookings', { serviceId: 'wash-full', car: { type: 'hatchback', model: 'Swift' }, slot: { date: tue, start }, addressId: a.body.id })).body.booking;
  const c = (await as('admin', 'post', `/api/app-admin/bookings/${b.ref}/confirm`)).body.booking;
  const job = await Job.findOne({ 'app.ref': b.ref }).lean();
  const worker = Object.keys(ids).find((k) => ids[k] === c.workerId)!;
  return { ref: b.ref as string, id: String(job!._id), worker };
};
const seen = async (ref: string) => (await app('get', `/bookings/${ref}`)).body.booking;

beforeEach(async () => {
  setClockForTests(() => istDate('2026-11-23', 600));
  setWorkerAlertSender((_w, message) => {
    workerAlerts.push(message);
  });
  workerAlerts = [];
  await seedAppData();
  const people: Array<[string, 'admin' | 'worker', string]> = [
    ['admin', 'admin', 'Both'],
    ['w2', 'worker', 'CleanCruisers'],
    ['w3', 'worker', 'CleanCruisers'],
  ];
  for (const [k, role, company] of people) {
    const u = await User.create({ name: k, email: `${k}@test.invalid`, password: 'x', role, company, phone: '9000000000' });
    ids[k] = String(u._id);
    tokens[k] = jwt.sign({ id: ids[k] }, process.env.JWT_SECRET!);
  }
});

afterAll(() => {
  setClockForTests(null);
  setWorkerAlertSender(null);
});

describe('the worker’s day on an app job', () => {
  it('on the way → start with photo → complete: the customer sees each step and gets the invoice', async () => {
    const { ref, id, worker } = await confirmedBooking();
    expect((await as(worker, 'post', `/api/app-worker/jobs/${id}/on-the-way`)).status).toBe(200);
    expect((await seen(ref)).status).toBe('onTheWay');

    expect((await as(worker, 'put', `/api/jobs/${id}/start`, { beforePhotoDataUrl: PHOTO })).status).toBe(200);
    expect((await seen(ref)).status).toBe('inService');

    const done = await as(worker, 'put', `/api/jobs/${id}/complete`, { afterPhotoDataUrls: [PHOTO], paymentMode: 'upi_online' });
    expect(done.status).toBe(200);
    const b = await seen(ref);
    expect(b.status).toBe('completed');
    expect(b.payment).toMatchObject({ status: 'paid', method: 'upi' });
    expect(b.invoice.number).toBe('CC/26-27/000001');
    expect(b.history.map((h: { note: string }) => h.note)).toEqual(['Request sent', 'Confirmed', 'Expert on the way', 'Work started', 'Completed']);
    expect((await app('get', '/wallet')).body.balance).toBe(22); // 5% cashback
    expect((await AppMessage.find().sort({ _id: -1 }).limit(1).lean())[0].template).toBe('invoice');
  });

  it('another worker can’t touch the job', async () => {
    const { id, worker } = await confirmedBooking();
    const other = worker === 'w2' ? 'w3' : 'w2';
    expect((await as(other, 'post', `/api/app-worker/jobs/${id}/on-the-way`)).body.message).toBe('This job is not assigned to you');
    expect((await as(other, 'put', `/api/jobs/${id}/start`, { beforePhotoDataUrl: PHOTO })).status).toBe(403);
  });

  it('a request not yet confirmed can’t be started', async () => {
    phone = '9876543210';
    const a = await app('post', '/addresses', { flat: 'B-12', area: 'Pocket C, Janakpuri', pincode: '110058' });
    const b = (await app('post', '/bookings', { serviceId: 'wash-full', car: { type: 'hatchback', model: '' }, slot: { date: tue, start: '09:00' }, addressId: a.body.id })).body.booking;
    // Assigned by hand in the old job screen without the Inbox, then cancelled by the customer.
    await app('post', `/bookings/${b.ref}/cancel`, {});
    await Job.updateOne({ 'app.ref': b.ref }, { $set: { workerId: ids.w2 } });
    const job = await Job.findOne({ 'app.ref': b.ref }).lean();
    expect((await as('w2', 'put', `/api/jobs/${job!._id}/start`, { beforePhotoDataUrl: PHOTO })).status).toBe(400);
    expect((await seen(b.ref)).status).toBe('cancelled');
  });
});

describe('no reject, no cancel by workers (H8)', () => {
  it('reject is refused for every job', async () => {
    const { id, worker } = await confirmedBooking();
    const r = await as(worker, 'put', `/api/jobs/${id}/reject`, { reason: 'Too far' });
    expect(r.status).toBe(403);
    expect((await Job.findById(id).lean())?.status).toBe('pending');
  });

  it('a worker can’t cancel an app job; the admin can, and the customer is told', async () => {
    const { ref, id, worker } = await confirmedBooking();
    expect((await as(worker, 'put', `/api/jobs/${id}/cancel`, { reason: 'Busy' })).status).toBe(403);
    expect((await seen(ref)).status).toBe('confirmed');
    expect((await as('admin', 'put', `/api/jobs/${id}/cancel`, { reason: 'Water supply problem' })).status).toBe(200);
    const b = await seen(ref);
    expect(b).toMatchObject({ status: 'cancelled', teamMessage: 'Water supply problem' });
    expect((await AppMessage.find().sort({ _id: -1 }).limit(1).lean())[0].template).toBe('booking_cancelled');
  });
});

describe('customer not available (H9)', () => {
  it('needs a photo; first time free', async () => {
    const { ref, id, worker } = await confirmedBooking();
    expect((await as(worker, 'post', `/api/app-worker/jobs/${id}/customer-not-available`, {})).body.message).toBe('Take a photo at the address first');
    const r = await as(worker, 'post', `/api/app-worker/jobs/${id}/customer-not-available`, {
      photoDataUrl: PHOTO,
      location: { lat: 28.62, lng: 77.08 },
    });
    expect(r.status).toBe(200);
    expect(r.body.job.attachments).toEqual(['https://example.invalid/photo.jpg']);
    expect(r.body.job.beforePhotoGPS).toEqual({ lat: 28.62, lng: 77.08 });
    expect((await seen(ref)).status).toBe('missed');
    expect((await app('get', '/me')).body.lateCancelFeeDue).toBe(0);
  });
});

describe('car is a different size (H11)', () => {
  it('work waits for the customer; the worker is told when they accept', async () => {
    const { ref, id, worker } = await confirmedBooking();
    const r = await as(worker, 'post', `/api/app-worker/jobs/${id}/car-size`, { to: 'suv' });
    expect(r.status).toBe(200);
    expect(r.body.newTotal).toBe(549);
    const blocked = await as(worker, 'put', `/api/jobs/${id}/start`, { beforePhotoDataUrl: PHOTO });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain('accept the new car size');

    const change = (await seen(ref)).pendingChange;
    await app('post', `/bookings/${ref}/changes/${change.id}/accept`);
    expect(workerAlerts[0]).toContain('accepted the new car size (₹549)');
    expect((await as(worker, 'put', `/api/jobs/${id}/start`, { beforePhotoDataUrl: PHOTO })).status).toBe(200);
    expect((await Job.findById(id).lean())?.price).toBe(549);
  });

  it('when the bigger car doesn’t fit the day, nothing changes and the office is told', async () => {
    const { ref, id, worker } = await confirmedBooking('16:00');
    const r = await as(worker, 'post', `/api/app-worker/jobs/${id}/car-size`, { to: 'suv' });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('office has been told');
    expect((await seen(ref)).pendingChange).toBeNull();
  });
});

describe('the worker alert', () => {
  it('a reassigned job alerts the new worker again', async () => {
    const { ref, id } = await confirmedBooking();
    await Job.updateOne({ _id: id }, { $set: { notificationSentAt: new Date() } });
    const first = (await Job.findById(id).lean())!.workerId!.toString();
    await request(server)
      .post(`/api/app-admin/workers/${first}/unavailable`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ date: tue });
    await as('admin', 'post', `/api/app-admin/bookings/${ref}/confirm`);
    const j = (await Job.findById(id).lean())!;
    expect(j.workerId!.toString()).not.toBe(first);
    expect(j.notificationSentAt ?? null).toBeNull();
    expect(j.visitId).toBe(ref);
  });
});
