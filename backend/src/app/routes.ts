// The customer app API, v1: docs/API_CONTRACT.md in the app repo.
// Mounted at /api/app/v1. Section 3 calls are public; the rest need the
// customer's Firebase login (./auth.ts).

import { NextFunction, Request, Response, Router } from 'express';
import { CAR_TYPES, CarType } from './models/catalog';
import { AppRequest, PHONE_RE, requireCustomer } from './auth';
import { appErrorHandler, invalid } from './errors';
import { isDateKey, parseHhmm } from './time';
import { AddressIn } from './services/common';
import * as bookings from './services/bookings';
import * as profile from './services/profile';
import { refOfInvoiceCode, verifyInvoiceSig } from './invoice/invoice';
import { invoicePdfFor } from './services/invoices';

type Handler = (req: AppRequest, res: Response) => Promise<unknown>;

const send =
  (fn: Handler, status = 200) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req as AppRequest, res)
      .then((body) => {
        if (body === undefined) res.status(204).end();
        else res.status(status).json(body);
      })
      .catch(next);
  };

const phoneOf = (req: AppRequest): string => req.phone!;

// ── Input checks ──────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const obj = (v: unknown, field: string): Obj => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid(field, 'Something is missing. Please try again.');
  return v as Obj;
};
const str = (v: unknown, field: string, max = 300): string => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > max) throw invalid(field, 'Something is not right. Please check and try again.');
  return v;
};
const optStr = (v: unknown, field: string, max = 300): string | null => (v === undefined || v === null ? null : str(v, field, max));

export const carIn = (v: unknown, field = 'car'): { type: CarType; model: string } => {
  const c = obj(v, field);
  if (!CAR_TYPES.includes(c.type as CarType)) throw invalid(field, 'Please pick your car size.');
  return { type: c.type as CarType, model: str(c.model, field, 60).trim() };
};

export const slotIn = (v: unknown, field = 'slot'): { date: string; start: number } => {
  const s = obj(v, field);
  const start = parseHhmm(s.start);
  if (!isDateKey(s.date) || start === null) throw invalid(field, 'Please pick a time.');
  return { date: s.date, start };
};

const extrasIn = (v: unknown): Record<string, number> => {
  if (v === undefined || v === null) return {};
  if (!Array.isArray(v) || v.length > 20) throw invalid('extras', 'One of the extras is not available.');
  const out: Record<string, number> = {};
  for (const e of v) {
    const x = obj(e, 'extras');
    if (typeof x.id !== 'string' || !Number.isInteger(x.qty)) throw invalid('extras', 'One of the extras is not available.');
    out[x.id] = (out[x.id] ?? 0) + (x.qty as number);
  }
  return out;
};

/** `seat:2,ac:1` (GET /availability). */
const extrasQuery = (v: unknown): Record<string, number> => {
  if (!v) return {};
  if (typeof v !== 'string') throw invalid('extras', 'One of the extras is not available.');
  const out: Record<string, number> = {};
  for (const part of v.split(',').filter(Boolean)) {
    const [id, q] = part.split(':');
    const qty = Number(q ?? '1');
    if (!id || !Number.isInteger(qty)) throw invalid('extras', 'One of the extras is not available.');
    out[id] = qty;
  }
  return out;
};


export const addressIn = (v: unknown, field = 'address'): AddressIn & { isDefault?: boolean } => {
  const a = obj(v, field);
  const label = (a.label ?? 'home') as AddressIn['label'];
  if (!['home', 'work', 'other'].includes(label)) throw invalid(field, 'Please pick home, work or other.');
  // Where the car stands, as the app words it (e.g. "Basement Covered · P2 pillar 14").
  const parking = optStr(a.parking, field, 80)?.trim() || null;
  let pin: AddressIn['pin'] = null;
  if (a.pin) {
    const p = obj(a.pin, field);
    if (typeof p.lat !== 'number' || typeof p.lng !== 'number' || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) {
      throw invalid(field, 'The map pin is not valid.');
    }
    pin = { lat: p.lat, lng: p.lng, source: p.source === 'pasted' ? 'pasted' : 'gps' };
  }
  const pincode = str(a.pincode, field, 6).trim();
  if (pincode && !/^\d{6}$/.test(pincode)) throw invalid(field, 'Please enter a 6-digit pincode.');
  return {
    label,
    flat: str(a.flat, field, 80).trim(),
    building: str(a.building, field, 120).trim(),
    area: str(a.area, field, 160).trim(),
    landmark: str(a.landmark, field, 120).trim(),
    pincode,
    parking,
    pin,
    ...(typeof a.isDefault === 'boolean' ? { isDefault: a.isDefault } : {}),
  };
};

const recipientIn = (v: unknown): bookings.Recipient | null => {
  if (v === undefined || v === null) return null;
  const r = obj(v, 'recipient');
  const name = str(r.name, 'recipient', 60).trim();
  const phone = str(r.phone, 'recipient', 10);
  if (name.length < 2 || !PHONE_RE.test(phone)) throw invalid('recipient', 'Please add the name and 10-digit number of the person at the car.');
  return { name, phone, notify: r.notify === true, consentAt: optStr(r.consentAt, 'recipient', 40) };
};

export const bookingIn = (body: unknown): bookings.BookingIn => {
  const b = obj(body, 'body');
  const expected = b.expectedTotal;
  if (expected !== undefined && expected !== null && !Number.isInteger(expected)) throw invalid('expectedTotal', 'Please try again.');
  return {
    clientRef: optStr(b.clientRef, 'clientRef', 40),
    expectedTotal: (expected as number | null | undefined) ?? null,
    serviceId: str(b.serviceId, 'serviceId', 60),
    car: carIn(b.car),
    extras: extrasIn(b.extras),
    slot: slotIn(b.slot),
    addressId: optStr(b.addressId, 'addressId', 40),
    address: b.address ? addressIn(b.address) : null,
    notes: str(b.notes, 'notes', 500).trim(),
    recipient: recipientIn(b.recipient),
    couponCode: optStr(b.couponCode, 'couponCode', 30),
    useCredit: b.useCredit === true,
    planId: optStr(b.planId, 'planId', 40),
  };
};

const num = (v: unknown): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

// ── Routes ────────────────────────────────────────────────────────────────────

export const appRouter = (): Router => {
  const r = Router();

  // Section 3: public.
  r.get('/config', send(() => profile.config()));
  r.get('/catalog', send(() => profile.catalog()));
  r.get('/offers', send(async () => ({ offers: await profile.offers() })));
  r.get(
    '/coverage',
    send(async (req) =>
      profile.coverage({
        lat: num(req.query.lat),
        lng: num(req.query.lng),
        pincode: typeof req.query.pincode === 'string' ? req.query.pincode : undefined,
      })
    )
  );

  // The GST invoice PDF: opened from WhatsApp and the app without a login;
  // the link's signature makes it unguessable.
  const sendInvoice = (ref: string | null, res: Response, next: NextFunction) => {
    if (!ref) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', details: {} } });
      return;
    }
    invoicePdfFor(ref)
      .then((inv) => {
        if (!inv) {
          res.status(404).json({ error: { code: 'NOT_FOUND', message: 'The bill is ready after the service.', details: {} } });
          return;
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="CleanCruisers-${inv.number.replace(/[^A-Za-z0-9-]/g, '-')}.pdf"`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(inv.pdf);
      })
      .catch(next);
  };
  // Old long link (?sig=…) and the short one (/i/CC-XXXX-<signature>).
  r.get('/invoices/:ref.pdf', (req: Request, res: Response, next: NextFunction) =>
    sendInvoice(verifyInvoiceSig(req.params.ref, req.query.sig) ? req.params.ref : null, res, next)
  );
  r.get('/i/:code', (req: Request, res: Response, next: NextFunction) => sendInvoice(refOfInvoiceCode(req.params.code), res, next));

  r.use(requireCustomer as never);

  // Section 4: profile and addresses.
  r.get('/me', send((req) => profile.me(phoneOf(req), req.firebaseUid)));
  r.put(
    '/me',
    send((req) => {
      const b = obj(req.body, 'body');
      return profile.updateMe(phoneOf(req), {
        name: b.name === undefined ? undefined : str(b.name, 'name', 60),
        car: b.car ? carIn(b.car) : undefined,
        referralCode: optStr(b.referralCode, 'referralCode', 20) ?? undefined,
      });
    })
  );
  r.delete('/me', send((req) => profile.deleteAccount(phoneOf(req))));
  r.get('/addresses', send(async (req) => ({ addresses: await profile.addresses(phoneOf(req)) })));
  r.post('/addresses', send((req) => profile.addAddress(phoneOf(req), addressIn(req.body)), 201));
  r.put('/addresses/:id', send((req) => profile.updateAddress(phoneOf(req), req.params.id, addressIn(req.body))));
  r.delete('/addresses/:id', send((req) => profile.deleteAddress(phoneOf(req), req.params.id)));

  // Section 5: booking.
  r.get(
    '/availability',
    send((req) => {
      const q = req.query;
      if (!isDateKey(q.date)) throw invalid('date', 'Please pick a day.');
      if (!CAR_TYPES.includes(q.car as CarType)) throw invalid('car', 'Please pick your car size.');
      return bookings.availability(str(q.serviceId, 'serviceId', 60), q.car as CarType, extrasQuery(q.extras), q.date);
    })
  );
  r.post('/quote', send(async (req) => ({ quote: await bookings.quote(phoneOf(req), bookingIn(req.body)) })));
  r.post('/bookings', send(async (req) => ({ booking: await bookings.createBooking(phoneOf(req), bookingIn(req.body)) }), 201));
  r.get(
    '/bookings',
    send(async (req) => ({ bookings: await bookings.myBookings(phoneOf(req), req.query.scope !== 'past') }))
  );
  r.get('/bookings/:ref', send(async (req) => ({ booking: await bookings.booking(phoneOf(req), req.params.ref) })));

  // Section 6: after booking.
  r.post(
    '/bookings/:ref/cancel',
    send(async (req) => ({
      booking: await bookings.cancel(phoneOf(req), req.params.ref, optStr(req.body?.reason, 'reason', 120)),
    }))
  );
  r.post(
    '/bookings/:ref/change-time',
    send(async (req) => ({ booking: await bookings.changeTime(phoneOf(req), req.params.ref, slotIn(req.body?.slot)) }))
  );
  r.post('/bookings/:ref/offer/accept', send(async (req) => ({ booking: await bookings.acceptOffer(phoneOf(req), req.params.ref) })));
  r.post('/bookings/:ref/offer/decline', send(async (req) => ({ booking: await bookings.declineOffer(phoneOf(req), req.params.ref) })));
  r.post('/bookings/:ref/keep-as-planned', send(async (req) => ({ booking: await bookings.keepAsPlanned(phoneOf(req), req.params.ref) })));
  r.post(
    '/bookings/:ref/changes/:id/accept',
    send(async (req) => ({ booking: await bookings.acceptChange(phoneOf(req), req.params.ref, req.params.id) }))
  );
  r.post(
    '/bookings/:ref/changes/:id/reject',
    send(async (req) => ({ booking: await bookings.rejectChange(phoneOf(req), req.params.ref, req.params.id) }))
  );
  r.get('/bookings/:ref/invoice', send((req) => bookings.invoice(phoneOf(req), req.params.ref)));

  // Sections 7–9.
  r.get('/wallet', send((req) => profile.wallet(phoneOf(req))));
  r.get('/plans', send(async (req) => ({ plans: await bookings.myPlans(phoneOf(req)) })));
  r.post(
    '/plans',
    send((req) => {
      const b = obj(req.body, 'body');
      return bookings.buyPlan(phoneOf(req), {
        clientRef: str(b.clientRef, 'clientRef', 40) || (() => { throw invalid('clientRef', 'Please try again.'); })(),
        planId: str(b.planId, 'planId', 40),
        car: carIn(b.car),
        addressId: str(b.addressId, 'addressId', 40),
        firstVisit: slotIn(b.firstVisit, 'firstVisit'),
      });
    }, 201)
  );
  r.get('/referral', send((req) => profile.referral(phoneOf(req))));

  // "Notify me when we launch" for customers outside the served area.
  r.get('/launch-interest', send((req) => profile.launchInterest(phoneOf(req))));
  r.post(
    '/launch-interest',
    send((req) => {
      const b = obj(req.body, 'body');
      const pincode = str(b.pincode, 'pincode', 6).trim();
      if (pincode && !/^\d{6}$/.test(pincode)) throw invalid('pincode', 'Enter a 6-digit pincode.');
      const lat = typeof b.lat === 'number' && Number.isFinite(b.lat) && Math.abs(b.lat) <= 90 ? b.lat : null;
      const lng = typeof b.lng === 'number' && Number.isFinite(b.lng) && Math.abs(b.lng) <= 180 ? b.lng : null;
      return profile.notifyOnLaunch(phoneOf(req), { pincode, area: str(b.area, 'area', 120).trim(), lat, lng });
    })
  );

  r.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', details: {} } });
  });
  r.use(appErrorHandler);
  return r;
};
