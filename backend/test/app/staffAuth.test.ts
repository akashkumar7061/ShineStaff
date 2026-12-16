// Staff logins: only an admin creates accounts, a password reset needs the
// emailed code, and an admin can change a worker's mobile number and password.

jest.mock('../../src/index', () => ({ getIO: () => null }));
jest.mock('../../src/config/cloudinary', () => ({ uploadToCloudinary: async () => '', saveLocally: () => '' }));
jest.mock('../../src/services/googleMapsService', () => ({
  resolveLocationInput: async () => null,
  isValidIndiaCoord: (lat: unknown, lng: unknown) => typeof lat === 'number' && typeof lng === 'number',
}));
const sent: Array<{ to: string; html: string }> = [];
jest.mock('../../src/config/mailer', () => ({
  sendMail: async (to: string, _subject: string, html: string) => {
    sent.push({ to, html });
  },
}));

import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import RefreshToken from '../../src/models/RefreshToken';
import authRoutes from '../../src/routes/authRoutes';
import workerRoutes from '../../src/routes/workerRoutes';
import { normalizePhone } from '../../src/utils/phone';

useTestDb();

const server = express().use(express.json()).use('/api/auth', authRoutes).use('/api/workers', workerRoutes);
let admin = '';
let adminId = '';

const makeUser = async (role: 'admin' | 'worker', phone: string, password = 'old-pass-1') =>
  User.create({
    name: role === 'admin' ? 'Owner' : 'Ravi',
    email: `${phone}@test.invalid`,
    password: await bcrypt.hash(password, 4),
    role,
    company: 'CleanCruisers',
    phone,
  });

const loginStatus = async (phone: string, password: string) =>
  (await request(server).post('/api/auth/login').send({ phone, password })).status;

const lastCode = () => /(\d{6})<\/h2>/.exec(sent[sent.length - 1].html)![1];

beforeEach(async () => {
  sent.length = 0;
  const a = await makeUser('admin', '9000000009');
  adminId = String(a._id);
  admin = jwt.sign({ id: adminId }, process.env.JWT_SECRET!);
});

describe('register is for admins only', () => {
  const body = { name: 'X', email: 'x@test.invalid', password: 'secret-1', phone: '9000000301', role: 'admin', company: 'Both' };

  it('nobody can sign themselves up, not even as a worker', async () => {
    expect((await request(server).post('/api/auth/register').send(body)).status).toBe(401);
    expect((await request(server).post('/api/auth/register').send({ ...body, role: 'worker' })).status).toBe(401);
    expect(await User.countDocuments({ email: 'x@test.invalid' })).toBe(0);
  });

  it('a worker cannot create accounts', async () => {
    const w = await makeUser('worker', '9000000302');
    const token = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);
    expect((await request(server).post('/api/auth/register').set('Authorization', `Bearer ${token}`).send(body)).status).toBe(403);
  });

  it('an admin can, without being logged into the new account', async () => {
    const res = await request(server).post('/api/auth/register').set('Authorization', `Bearer ${admin}`).send(body);
    expect(res.status).toBe(201);
    expect(res.body.token).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('forgot password', () => {
  it('the code is only emailed, never returned, and is needed to reset', async () => {
    const w = await makeUser('worker', '9000000401');
    const ask = await request(server).post('/api/auth/forgot-password').send({ email: w.email });
    expect(ask.status).toBe(200);
    expect(JSON.stringify(ask.body)).not.toMatch(/\d{6}/);
    expect(sent).toHaveLength(1);

    // The old hole: email + new password without a code.
    expect((await request(server).post('/api/auth/reset-password').send({ email: w.email, newPassword: 'hacked-1' })).status).toBe(400);
    expect((await request(server).post('/api/auth/reset-password').send({ email: w.email, code: '000000', newPassword: 'hacked-1' })).status).toBe(400);
    expect(await loginStatus('9000000401', 'hacked-1')).toBe(401);

    await RefreshToken.create({ token: 'old-session', userId: w._id, expiresAt: new Date(Date.now() + 86400000) });
    const ok = await request(server).post('/api/auth/reset-password').send({ email: w.email, code: lastCode(), newPassword: 'new-pass-1' });
    expect(ok.status).toBe(200);
    expect(await loginStatus('9000000401', 'new-pass-1')).toBe(200);
    expect(await loginStatus('9000000401', 'old-pass-1')).toBe(401);
    expect(await RefreshToken.countDocuments({ token: 'old-session' })).toBe(0);
    // A used code does not work twice.
    expect((await request(server).post('/api/auth/reset-password').send({ email: w.email, code: lastCode(), newPassword: 'again-1' })).status).toBe(400);
  });

  it('5 wrong codes lock it; unknown emails get the same answer; query objects are refused', async () => {
    const w = await makeUser('worker', '9000000402');
    await request(server).post('/api/auth/forgot-password').send({ email: w.email });
    const code = lastCode();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) {
      expect((await request(server).post('/api/auth/reset-password').send({ email: w.email, code: wrong, newPassword: 'x-pass-1' })).status).toBe(400);
    }
    expect((await request(server).post('/api/auth/reset-password').send({ email: w.email, code, newPassword: 'x-pass-1' })).status).toBe(429);
    // A second code right away is refused (1 minute).
    expect((await request(server).post('/api/auth/forgot-password').send({ email: w.email })).status).toBe(429);

    const unknown = await request(server).post('/api/auth/forgot-password').send({ email: 'nobody@test.invalid' });
    expect(unknown.status).toBe(200);
    expect(sent).toHaveLength(1);

    expect((await request(server).post('/api/auth/reset-password').send({ email: { $ne: null }, code: { $ne: null }, newPassword: 'x-pass-1' })).status).toBe(400);
    expect((await request(server).post('/api/auth/login').send({ phone: { $ne: null }, password: 'old-pass-1' })).status).toBe(401);
  });

  it('the code hash never leaves the server', async () => {
    const w = await makeUser('worker', '9000000403');
    await request(server).post('/api/auth/forgot-password').send({ email: w.email });
    const token = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);
    const me = await request(server).get('/api/auth/profile').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).not.toMatch(/resetCode/);
  });
});

describe('admin edits a worker', () => {
  it('changes the mobile number: the new one logs in, the old one does not', async () => {
    const w = await makeUser('worker', '9000000501');
    const res = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ phone: '+91 90000 00599' });
    expect(res.status).toBe(200);
    expect(res.body.worker.phone).toBe('9000000599');
    expect(res.body.worker.password).toBeUndefined();
    expect(await loginStatus('9000000599', 'old-pass-1')).toBe(200);
    expect(await loginStatus('9000000501', 'old-pass-1')).toBe(401);
  });

  it("refuses a number that is someone else's, or not a mobile number", async () => {
    const w = await makeUser('worker', '9000000502');
    await makeUser('worker', '+919000000503');
    const taken = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ phone: '9000000503' });
    expect(taken.status).toBe(409);
    const bad = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ phone: '12345' });
    expect(bad.status).toBe(400);
    expect((await User.findById(w._id))!.phone).toBe('9000000502');
    // Adding a worker with a number in use is refused too.
    const add = await request(server)
      .post('/api/workers')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'Dup', phone: '9000000502', password: 'pw-for-test', company: 'CleanCruisers' });
    expect(add.status).toBe(409);
  });

  it('sets a new password and logs the worker out everywhere', async () => {
    const w = await makeUser('worker', '9000000504');
    await RefreshToken.create({ token: 'phone-session', userId: w._id, expiresAt: new Date(Date.now() + 86400000) });
    const short = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ newPassword: '123' });
    expect(short.status).toBe(400);
    const res = await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ newPassword: 'fresh-pass-1' });
    expect(res.status).toBe(200);
    expect(await loginStatus('9000000504', 'fresh-pass-1')).toBe(200);
    expect(await loginStatus('9000000504', 'old-pass-1')).toBe(401);
    expect(await RefreshToken.countDocuments({ token: 'phone-session' })).toBe(0);
  });

  it('leaving the password blank keeps it; a worker cannot use this', async () => {
    const w = await makeUser('worker', '9000000505');
    expect((await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${admin}`).send({ name: 'Ravi K', newPassword: '' })).status).toBe(200);
    expect(await loginStatus('9000000505', 'old-pass-1')).toBe(200);
    const token = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);
    expect((await request(server).put(`/api/workers/${w._id}`).set('Authorization', `Bearer ${token}`).send({ newPassword: 'mine-pass-1' })).status).toBe(403);
  });

  it('a worker changing their own number gets the same checks', async () => {
    const w = await makeUser('worker', '9000000506');
    await makeUser('worker', '9000000507');
    const token = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);
    expect((await request(server).put('/api/auth/profile').set('Authorization', `Bearer ${token}`).send({ phone: '9000000507' })).status).toBe(409);
  });
});

it('mobile numbers', () => {
  expect(normalizePhone('+91 98765-43210')).toBe('9876543210');
  expect(normalizePhone('919876543210')).toBe('9876543210');
  expect(normalizePhone('09876543210')).toBe('9876543210');
  expect(normalizePhone('12345')).toBeNull();
  expect(normalizePhone({ $ne: null })).toBeNull();
});
