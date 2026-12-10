// First-run data for the customer app: the catalog, plans, coupons and app
// settings, taken from the app's current prices and the owner's decisions
// (catalog.seed.json is exported from the app's fake server so both sides
// start identical).
//
// Only inserts what is missing: anything the admin has edited is never
// overwritten. Safe to run on every start.

import seed from './catalog.seed.json';
import { CatalogPlan, CatalogService } from '../models/catalog';
import { Coupon } from '../models/customer';
import { AppSettings } from '../models/AppSettings';

type SeedService = (typeof seed.catalog.services)[number];

const material = seed.materialCost as Record<string, number>;

const serviceDoc = (s: SeedService, i: number) => ({
  serviceId: s.id,
  category: s.category,
  name: s.name,
  active: s.active,
  prices: s.prices,
  durationMinutes: s.durationMinutes,
  materialCost: material[s.id] ?? 0,
  extras: s.extras.map((e) => ({ ...e, materialCost: material[e.id] ?? 0 })),
  sortOrder: i,
});

export const seedAppData = async (): Promise<{ services: number; plans: number; coupons: number; settings: boolean }> => {
  let services = 0;
  for (const [i, s] of seed.catalog.services.entries()) {
    const r = await CatalogService.updateOne(
      { serviceId: s.id },
      { $setOnInsert: serviceDoc(s, i) },
      { upsert: true }
    );
    services += r.upsertedCount;
  }

  let plans = 0;
  for (const p of seed.catalog.plans) {
    const r = await CatalogPlan.updateOne(
      { planId: p.id },
      {
        $setOnInsert: {
          planId: p.id,
          name: p.name,
          serviceId: p.serviceId,
          visits: p.visits,
          days: p.days,
          prices: p.prices,
          includes: p.includes,
          onlyInAreas: p.onlyInAreas,
          active: true,
        },
      },
      { upsert: true }
    );
    plans += r.upsertedCount;
  }

  let coupons = 0;
  for (const c of seed.coupons) {
    const r = await Coupon.updateOne(
      { code: c.code },
      {
        $setOnInsert: {
          code: c.code,
          title: c.title,
          flatOff: c.flatOff,
          percentOff: c.percentOff,
          minBill: c.minBill,
          firstBookingOnly: c.firstBookingOnly,
          weekdaysOnly: c.weekdaysOnly,
          cars: c.cars,
          categories: c.categories,
          active: c.active,
        },
      },
      { upsert: true }
    );
    coupons += r.upsertedCount;
  }

  const st = seed.settings;
  const r = await AppSettings.updateOne(
    { settingsId: 'app' },
    {
      $setOnInsert: {
        settingsId: 'app',
        ...st,
        coveredPincodePrefixes: seed.coveredPincodePrefixes,
        planPincodes: seed.planPincodes,
        catalogVersion: seed.catalog.version,
      },
    },
    { upsert: true }
  );

  return { services, plans, coupons, settings: r.upsertedCount > 0 };
};
