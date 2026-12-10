// S1: the customer-app data model and its first-run seed.
import { useTestDb } from '../helpers/db';
import Job from '../../src/models/Job';
import User from '../../src/models/User';
import { CatalogPlan, CatalogService } from '../../src/app/models/catalog';
import { AppCustomer, AppAddress, Coupon, CreditEntry } from '../../src/app/models/customer';
import { AppSettings, appSettings } from '../../src/app/models/AppSettings';
import { seedAppData } from '../../src/app/seed/seedAppData';

useTestDb();

describe('first-run seed', () => {
  it('creates the catalog, plans, coupons and settings once', async () => {
    const first = await seedAppData();
    expect(first).toEqual({ services: 11, plans: 2, coupons: 4, settings: true });
    const again = await seedAppData();
    expect(again).toEqual({ services: 0, plans: 0, coupons: 0, settings: false });
  });

  it('matches the app\'s prices, durations and rules', async () => {
    await seedAppData();
    const wash = await CatalogService.findOne({ serviceId: 'wash-full' }).lean();
    expect(wash?.prices).toEqual({ hatchback: 449, sedan: 499, suv: 549, luxury: 549 });
    expect(wash?.durationMinutes.suv).toBe(150);
    expect(wash?.materialCost).toBe(60);
    expect(wash?.extras.find((e) => e.id === 'seat')).toMatchObject({ price: 100, maxQty: 7, minutes: 15 });
    const full = await CatalogService.findOne({ serviceId: 'full-package' }).lean();
    expect(full?.category).toBe('detailing');
    expect(full?.durationMinutes.hatchback).toBe(300);

    const bucket = await CatalogPlan.findOne({ planId: 'monthly-bucket' }).lean();
    expect(bucket?.prices.hatchback).toBe(899);
    expect(bucket?.onlyInAreas).toBe(true);

    const first50 = await Coupon.findOne({ code: 'FIRST50' }).lean();
    expect(first50).toMatchObject({ flatOff: 50, minBill: 349, firstBookingOnly: true, categories: ['wash'] });

    const s = await appSettings();
    expect(s.open).toBe(480);
    expect(s.close).toBe(1080);
    expect(s.marginFloor).toBe(60);
    expect(s.pendingLimit).toBe(2);
    expect(s.coveredPincodePrefixes).toEqual(['110', '1220', '2013']);
  });

  it('never overwrites what the admin changed', async () => {
    await seedAppData();
    await CatalogService.updateOne({ serviceId: 'wash-full' }, { $set: { 'prices.hatchback': 499 } });
    await AppSettings.updateOne({ settingsId: 'app' }, { $set: { close: 17 * 60 } });
    await seedAppData();
    expect((await CatalogService.findOne({ serviceId: 'wash-full' }))?.prices.hatchback).toBe(499);
    expect((await appSettings()).close).toBe(17 * 60);
  });
});

describe('jobs from the app', () => {
  const base = {
    title: 'Exterior + Interior Wash',
    company: 'CleanCruisers' as const,
    clientName: 'Rahul',
    clientPhone: '9876543210',
  };
  const app = {
    ref: 'CC-TEST0001',
    phone: '9876543210',
    serviceId: 'wash-full',
    carType: 'hatchback',
    carModel: 'Swift',
    extras: [{ id: 'seat', qty: 2 }],
    startMinute: 540,
    durationMinutes: 150,
    address: { flat: 'B-12', area: 'Janakpuri' },
    bill: { total: 649 },
  };

  it('keeps the app details and the new statuses', async () => {
    const j = await Job.create({ ...base, source: 'app', clientRef: 'CC-AAAA1111', status: 'on_the_way', app });
    const back = await Job.findById(j._id).lean();
    expect(back?.source).toBe('app');
    expect(back?.app?.extras).toEqual([{ id: 'seat', qty: 2 }]);
    expect(back?.app?.bill).toEqual({ total: 649 });
    await Job.updateOne({ _id: j._id }, { status: 'missed' });
    expect((await Job.findById(j._id))?.status).toBe('missed');
  });

  it('one clientRef can never make two jobs; admin jobs need none', async () => {
    await Job.create({ ...base, source: 'app', clientRef: 'CC-DUP00001', app });
    await expect(
      Job.create({ ...base, source: 'app', clientRef: 'CC-DUP00001', app: { ...app, ref: 'CC-TEST0002' } })
    ).rejects.toThrow(/duplicate key/);
    await Job.create(base);
    await Job.create(base);
    expect(await Job.countDocuments({ source: 'admin' })).toBe(2);
  });

  it('existing jobs are unchanged (no app block, source admin)', async () => {
    const j = await Job.create(base);
    const back = await Job.findById(j._id).lean();
    expect(back?.app).toBeUndefined();
    expect(back?.source).toBe('admin');
  });
});

describe('customers and workers', () => {
  it('a customer is a verified 10-digit mobile with a unique referral code', async () => {
    await AppCustomer.create({ phone: '9876543210', referralCode: 'ABC1234' });
    await expect(AppCustomer.create({ phone: '12345', referralCode: 'XYZ' })).rejects.toThrow();
    await expect(AppCustomer.create({ phone: '9876500000', referralCode: 'ABC1234' })).rejects.toThrow(/duplicate key/);
  });

  it('addresses need house and area; credit rows keep what is left', async () => {
    await expect(AppAddress.create({ phone: '9876543210', flat: '', area: 'Janakpuri' })).rejects.toThrow();
    const a = await AppAddress.create({ phone: '9876543210', flat: 'B-12', area: 'Janakpuri' });
    expect(a.coverage).toBe('unverified');
    const c = await CreditEntry.create({ phone: '9876543210', amount: 32, kind: 'cashback', remaining: 32, expiresOn: '2027-01-22' });
    expect(c.remaining).toBe(32);
  });

  it('workers get a skills list, empty by default', async () => {
    const w = await User.create({
      name: 'W', email: 'w@x.in', password: 'x', role: 'worker', company: 'Both', phone: '9000000001',
    });
    expect(w.skills).toEqual([]);
    w.skills = ['detailing'];
    await w.save();
    expect((await User.findById(w._id))?.skills).toEqual(['detailing']);
  });
});

