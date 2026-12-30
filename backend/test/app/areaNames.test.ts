// Area names: which part of Delhi NCR a booking is in, from its address and pin.

jest.mock('../../src/index', () => ({ getIO: () => null }));
jest.mock('../../src/config/cloudinary', () => ({ uploadToCloudinary: async () => '', saveLocally: () => '' }));

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import jobRoutes from '../../src/routes/jobRoutes';
import biRoutes from '../../src/routes/biRoutes';
import reportRoutes from '../../src/routes/reportRoutes';
import { areaOf, metroText } from '../../src/utils/areaName';

useTestDb();

const pin = (lat: number, lng: number, address = '') => areaOf({ address, location: { lat, lng }, source: 'app' });
const text = (address: string) => areaOf({ address });

describe('area of a pin', () => {
  it.each([
    [28.6193, 77.0283, 'Nishat Park', 'Dwarka Mor (0.5 km)'],
    [28.623, 77.045, 'Nawada', 'Nawada (0.3 km)'],
    [28.592, 77.04, 'Sector 12, Dwarka', 'Dwarka Sector 12 (0.1 km)'],
    [28.4227, 77.099, 'Sector 56, Gurgaon', 'Sector 55-56 (0.6 km)'],
    [28.529, 77.154, 'Vasant Kunj', ''], // no station within 3 km
  ])('%s, %s is %s', (lat, lng, area, metro) => {
    const a = pin(lat, lng);
    expect(a.area).toBe(area);
    expect(metroText(a)).toBe(metro);
  });

  it('is empty outside Delhi NCR', () => {
    expect(pin(27.18, 78.01)).toEqual({ area: '', nearMetro: '', metroKm: null });
  });

  it('prefers the colony in the address, and ignores one far from an exact pin', () => {
    expect(pin(28.6193, 77.0283, 'H 4, Nawada').area).toBe('Nawada');
    expect(pin(28.5677, 77.2433, 'H 4, Nawada').area).toBe('Lajpat Nagar');
  });
});

describe('area of an address without an exact pin', () => {
  it.each([
    ['H No 12, Nawada, near Dwarka Mor', 'Nawada'],
    ['Flat 4 sec-12 Dwarka', 'Sector 12, Dwarka'],
    ['Janak Puri C2B', 'Janakpuri'],
    ['dwarka mor metro ke paas', 'Dwarka Mor'],
    ['Sector 56 Gurugram', 'Sector 56, Gurgaon'],
    ['Shipra Sun City, Indirapuram, Ghaziabad', 'Indirapuram, Ghaziabad'],
    ['Ram Nagar', ''], // several of them: say nothing
    ['https://maps.app.goo.gl/abc', ''],
    ['', ''],
  ])('"%s" is "%s"', (address, area) => expect(text(address).area).toBe(area));

  it('reads coordinates typed as the address', () => {
    expect(text('28.6193, 77.0283').area).toBe('Nishat Park');
  });

  it('trusts the address over a pin that was only guessed from it', () => {
    const a = areaOf({ address: 'H 4, Nawada', location: { lat: 28.5677, lng: 77.2433 } });
    expect([a.area, a.nearMetro]).toEqual(['Nawada', 'Nawada']);
  });
});

it('the office gets the area in lists and exports, workers do not', async () => {
  const user = (name: string, role: 'admin' | 'worker', phone: string) =>
    User.create({ name, email: `${phone}@test.invalid`, password: 'x', role, company: 'Both', phone });
  const [a, w] = await Promise.all([user('Owner', 'admin', '9000000009'), user('Ravi', 'worker', '9000000101')]);
  await Job.create({ title: 'Wash', clientName: 'Test', clientPhone: '9000000001', address: 'H 4', company: 'CleanCruisers', price: 449, date: '2026-01-10', timeSlot: '10:00', status: 'accepted', workerId: w._id, location: { lat: 28.6193, lng: 77.0283 } });
  const server = express().use('/jobs', jobRoutes).use('/bi', biRoutes).use('/reports', reportRoutes);
  const get = (url: string, id: unknown) => request(server).get(url).set('Authorization', `Bearer ${jwt.sign({ id: String(id) }, process.env.JWT_SECRET!)}`);
  const area = { area: 'Nishat Park', nearMetro: 'Dwarka Mor', metroKm: 0.5 };
  expect((await get('/jobs', a._id)).body[0]).toMatchObject(area);
  expect((await get('/bi/export-all', a._id)).body.jobs[0]).toMatchObject(area);
  expect((await get('/reports/customers', a._id)).text).toContain('"Nishat Park","Dwarka Mor (0.5 km)"');
  const mine = (await get('/jobs', w._id)).body;
  expect(mine).toHaveLength(1);
  expect(mine[0].area).toBeUndefined();
});
