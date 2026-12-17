// "Notify me when we launch": customers outside the served area leave their
// place; the admin sees the waiting areas. Local throw-away database.

process.env.APP_AUTH_DEV = 'true';

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import { AppCustomer, LaunchInterest } from '../../src/app/models/customer';
import { appRouter } from '../../src/app/routes';
import { appAdminRouter } from '../../src/app/adminRoutes';
import { istDate, setClockForTests } from '../../src/app/time';

useTestDb();

const server = express().use(express.json()).use('/api/app/v1', appRouter()).use('/api/app-admin', appAdminRouter());
const as = (phone: string) => `Bearer dev:${phone}`;
let admin = '';

beforeEach(async () => {
  setClockForTests(() => istDate('2026-12-17', 600));
  const a = await User.create({ name: 'Owner', email: 'o@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  admin = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
});

afterAll(() => setClockForTests(null));

describe('notify me when we launch', () => {
  it('saves one entry per customer; asking again moves it', async () => {
    const before = await request(server).get('/api/app/v1/launch-interest').set('Authorization', as('9811111111'));
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ registered: false, pincode: null, area: null, at: null });

    const first = await request(server)
      .post('/api/app/v1/launch-interest')
      .set('Authorization', as('9811111111'))
      .send({ pincode: '400001', area: 'Colaba, Mumbai', lat: 18.92, lng: 72.83 });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ registered: true, pincode: '400001', area: 'Colaba, Mumbai' });

    await request(server).post('/api/app/v1/launch-interest').set('Authorization', as('9811111111')).send({ pincode: '302001', area: 'Jaipur' });
    expect(await LaunchInterest.countDocuments()).toBe(1);
    expect((await request(server).get('/api/app/v1/launch-interest').set('Authorization', as('9811111111'))).body.pincode).toBe('302001');
  });

  it('needs a login and a pincode or a map pin', async () => {
    expect((await request(server).post('/api/app/v1/launch-interest').send({ pincode: '400001' })).status).toBe(401);
    const none = await request(server).post('/api/app/v1/launch-interest').set('Authorization', as('9811111111')).send({ area: 'Somewhere' });
    expect(none.status).toBe(400);
    const bad = await request(server).post('/api/app/v1/launch-interest').set('Authorization', as('9811111111')).send({ pincode: '4000' });
    expect(bad.status).toBe(400);
    const pinOnly = await request(server).post('/api/app/v1/launch-interest').set('Authorization', as('9811111111')).send({ lat: 19.07, lng: 72.87 });
    expect(pinOnly.status).toBe(200);
  });

  it('the admin sees waiting areas, most people first; workers cannot', async () => {
    await AppCustomer.create({ phone: '9822222222', name: 'Ravi Kumar', referralCode: 'RAVI22' });
    for (const [phone, pincode, area] of [
      ['9811111111', '400001', 'Colaba'],
      ['9822222222', '400001', 'colaba'],
      ['9833333333', '400001', 'Fort'],
      ['9844444444', '302001', 'Jaipur'],
    ]) {
      await request(server).post('/api/app/v1/launch-interest').set('Authorization', as(phone)).send({ pincode, area });
    }
    const res = await request(server).get('/api/app-admin/waiting-areas').set('Authorization', `Bearer ${admin}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(4);
    expect(res.body.areas[0]).toMatchObject({ pincode: '400001', count: 3 });
    // Same name in other case counts once.
    expect(res.body.areas[0].areas.map((a: string) => a.toLowerCase()).sort()).toEqual(['colaba', 'fort']);
    expect(res.body.areas[1]).toMatchObject({ pincode: '302001', count: 1 });
    expect(res.body.recent.find((x: { phone: string }) => x.phone === '9822222222').name).toBe('Ravi Kumar');

    const w = await User.create({ name: 'W', email: 'w@test.invalid', password: 'x', role: 'worker', company: 'CleanCruisers', phone: '9000000008' });
    const wt = jwt.sign({ id: String(w._id) }, process.env.JWT_SECRET!);
    expect((await request(server).get('/api/app-admin/waiting-areas').set('Authorization', `Bearer ${wt}`)).status).toBe(403);
  });

  it('deleting the account removes it', async () => {
    await request(server).post('/api/app/v1/launch-interest').set('Authorization', as('9811111111')).send({ pincode: '400001' });
    expect((await request(server).delete('/api/app/v1/me').set('Authorization', as('9811111111'))).status).toBe(200);
    expect(await LaunchInterest.countDocuments({ phone: '9811111111' })).toBe(0);
  });
});
