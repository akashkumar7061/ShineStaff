// Worker skills from ShineStaff's own Worker Management (/api/workers): the
// detailing skill is what lets the customer app offer detailing slots.

process.env.APP_AUTH_DEV = 'true';

jest.mock('../../src/index', () => ({ getIO: () => null }));
jest.mock('../../src/config/cloudinary', () => ({ uploadToCloudinary: async () => '', saveLocally: () => '' }));
jest.mock('../../src/services/googleMapsService', () => ({
  resolveLocationInput: async () => null,
  isValidIndiaCoord: (lat: unknown, lng: unknown) => typeof lat === 'number' && typeof lng === 'number',
}));

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import workerRoutes from '../../src/routes/workerRoutes';
import { appRouter } from '../../src/app/routes';
import { istDate, setClockForTests } from '../../src/app/time';
import { seedAppData } from '../../src/app/seed/seedAppData';

useTestDb();

const server = express().use(express.json()).use('/api/workers', workerRoutes).use('/api/app/v1', appRouter());
let admin = '';

const detailingOpenAt9 = async () => {
  const res = await request(server)
    .get('/api/app/v1/availability?serviceId=full-package&car=hatchback&date=2026-11-24')
    .set('Authorization', 'Bearer dev:9876543210');
  return res.body.slots.find((s: { start: string }) => s.start === '09:00').open as boolean;
};

beforeEach(async () => {
  setClockForTests(() => istDate('2026-11-23', 600));
  await seedAppData();
  const a = await User.create({ name: 'Owner', email: 'o@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  admin = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
});

afterAll(() => setClockForTests(null));

describe('worker skills', () => {
  it('a new worker can be added as a detailing worker', async () => {
    const res = await request(server)
      .post('/api/workers')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'Ravi', phone: '9000000101', password: 'pw-for-test', company: 'CleanCruisers', skills: ['detailing', 'juggling'] });
    expect(res.status).toBe(201);
    expect(res.body.worker.skills).toEqual(['detailing']); // unknown skills are dropped
  });

  it('detailing slots open only once a worker has the skill', async () => {
    const w = await User.create({ name: 'Sunil', email: 's@test.invalid', password: 'x', role: 'worker', company: 'CleanCruisers', phone: '9000000102' });
    expect(await detailingOpenAt9()).toBe(false);

    const on = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ skills: ['detailing'] });
    expect(on.status).toBe(200);
    expect(await detailingOpenAt9()).toBe(true);

    // Editing something else keeps the skill; an empty list removes it.
    await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ weeklyHoliday: 'Sunday' });
    expect((await User.findById(w._id).lean())?.skills).toEqual(['detailing']);
    await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ skills: [] });
    expect(await detailingOpenAt9()).toBe(false);
  });
});
