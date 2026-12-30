// A worker who leaves keeps their name on old work, in every export. Workers
// removed by the old permanent delete get their name back from the audit log.

jest.mock('../../src/index', () => ({ getIO: () => null }));
jest.mock('../../src/config/cloudinary', () => ({ uploadToCloudinary: async () => '', saveLocally: () => '' }));

import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import AuditLog from '../../src/models/AuditLog';
import Attendance from '../../src/models/Attendance';
import RefreshToken from '../../src/models/RefreshToken';
import workerRoutes from '../../src/routes/workerRoutes';
import jobRoutes from '../../src/routes/jobRoutes';
import biRoutes from '../../src/routes/biRoutes';
import reportRoutes from '../../src/routes/reportRoutes';
import salaryRoutes from '../../src/routes/salaryRoutes';

useTestDb();

const server = express().use(express.json())
  .use('/workers', workerRoutes).use('/jobs', jobRoutes).use('/bi', biRoutes).use('/reports', reportRoutes).use('/salary', salaryRoutes);
let admin = '';
let ravi: any;
let n = 0;

const get = (url: string, token = admin) => request(server).get(url).set('Authorization', `Bearer ${token}`);
const leave = (id: unknown) => request(server).delete(`/workers/${id}`).set('Authorization', `Bearer ${admin}`);
const addWorker = (name: string) => {
  n += 1;
  return User.create({ name, email: `w${n}@test.invalid`, password: 'x', role: 'worker', company: 'CleanCruisers', phone: String(9000000100 + n), monthlySalary: 9000 });
};
const addJob = (workerId: unknown, price: number, over: object = {}) =>
  Job.collection.insertOne({ title: 'Wash', clientName: 'Test', clientPhone: '9000000001', address: 'x', company: 'CleanCruisers', price, date: '2026-01-10', timeSlot: '10:00', status: 'completed', workerId, ...over } as any);
const EXPORT = '/jobs?startDate=2026-01-01&endDate=2026-01-31&forExport=true';
const nameByPrice = (jobs: any[]) => Object.fromEntries(jobs.map((j) => [j.price, j.workerId?.name ?? null]));

beforeEach(async () => {
  const a = await User.create({ name: 'Owner', email: 'o@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  admin = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
  ravi = await addWorker('Ravi');
});

describe('a worker who leaves', () => {
  it('keeps the account but cannot use it, and is off the working list', async () => {
    await RefreshToken.collection.insertOne({ userId: ravi._id, token: 't' } as any);
    const raviToken = jwt.sign({ id: String(ravi._id) }, process.env.JWT_SECRET!);
    expect((await leave(ravi._id)).status).toBe(200);
    const saved = await User.findById(ravi._id).lean();
    expect(saved).toMatchObject({ name: 'Ravi', status: 'inactive' });
    expect(saved?.leftAt).toBeInstanceOf(Date);
    expect(await RefreshToken.countDocuments({ userId: ravi._id })).toBe(0);
    expect((await get('/jobs', raviToken)).status).toBeGreaterThanOrEqual(401);
    expect((await get('/workers')).body).toHaveLength(0);
    expect((await get('/workers?includeLeft=true')).body).toHaveLength(1);
  });

  it('cannot leave with upcoming bookings; old and cancelled ones do not matter', async () => {
    await addJob(ravi._id, 1);
    await addJob(ravi._id, 2, { date: '2099-01-01', status: 'cancelled' });
    await addJob(ravi._id, 3, { date: '2099-01-02', status: 'accepted' });
    const res = await leave(ravi._id);
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('1 upcoming booking (2099-01-02)');
    await Job.deleteOne({ price: 3 });
    expect((await leave(ravi._id)).status).toBe(200);
  });

  it('can come back', async () => {
    await leave(ravi._id);
    const add = await request(server).post('/workers').set('Authorization', `Bearer ${admin}`)
      .send({ name: 'Ravi', phone: ravi.phone, password: 'pw-for-test', company: 'CleanCruisers' });
    expect(add.status).toBe(409);
    expect(add.body.message).toContain('Ravi, who left');
    await request(server).put(`/workers/${ravi._id}`).set('Authorization', `Bearer ${admin}`).send({ status: 'active' });
    expect((await get('/workers')).body[0]).toMatchObject({ name: 'Ravi', leftAt: null });
  });

  it('stays in the salary of the months worked, not later ones', async () => {
    await User.updateOne({ _id: ravi._id }, { status: 'inactive', leftAt: new Date('2026-02-10') });
    expect(JSON.stringify((await get('/salary/bulk-dashboard?month=2026-02')).body)).toContain('Ravi');
    expect(JSON.stringify((await get('/salary/bulk-dashboard?month=2026-03')).body)).not.toContain('Ravi');
  });
});

describe('exports', () => {
  it('name everyone who did the work', async () => {
    const [oldA, oldB, sameName, unknown] = [1, 2, 3, 4].map(() => new mongoose.Types.ObjectId());
    const log = (id: unknown, name: string) => AuditLog.create({ adminId: new mongoose.Types.ObjectId(), action: 'deleted', entityType: 'Worker', entityId: String(id), summary: `Deleted worker profile for ${name}` });
    await Promise.all([log(oldA, 'Ramesh'), log(oldB, 'Sunil'), log(sameName, 'Sunil')]);
    const now = await addWorker('Amit');
    await Promise.all([addJob(now._id, 1), addJob(ravi._id, 2), addJob(oldA, 3), addJob(oldB, 4), addJob(sameName, 5), addJob(unknown, 6), addJob(undefined, 7), addJob(ravi._id, 8)]);
    await Attendance.collection.insertOne({ workerId: oldA, date: '2026-01-10', status: 'present', location: { lat: 1, lng: 1 } } as any);
    await leave(ravi._id);

    const tail = (id: unknown) => String(id).slice(-6);
    const expected = {
      1: 'Amit', 2: 'Ravi (Left)', 3: 'Ramesh (Left)', 4: `Sunil ${tail(oldB)} (Left)`, 5: `Sunil ${tail(sameName)} (Left)`,
      6: `Deleted worker ${tail(unknown)}`, 7: null, 8: 'Ravi (Left)',
    };
    expect(nameByPrice((await get(EXPORT)).body)).toEqual(expected);
    const all = (await get('/bi/export-all')).body;
    expect(nameByPrice(all.jobs)).toEqual(expected);
    expect(all.attendance[0].workerId.name).toBe('Ramesh (Left)');
    expect((await get('/reports/customers')).text).toContain('Ramesh (Left)');
    // Normal screens are unchanged.
    expect(nameByPrice((await get('/jobs')).body)).toMatchObject({ 2: 'Ravi', 3: null });
  });
});
