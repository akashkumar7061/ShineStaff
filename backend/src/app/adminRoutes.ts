// Admin side of the customer app (parity spec G): Inbox, one-tap Confirm,
// customer requests, phone bookings, catalog, coupons and app settings.
// Mounted at /api/app-admin; ShineStaff admin login only.

import { NextFunction, Request, Response, Router } from 'express';
import { authenticateJWT, authorizeRoles, AuthRequest } from '../middleware/auth';
import { logAudit } from '../utils/auditLog';
import User from '../models/User';
import { AdminError, ApiError } from './errors';
import { CAR_TYPES, CarType } from './models/catalog';
import { isDateKey, parseHhmm, todayKey } from './time';
import { bookingIn } from './routes';
import { availability } from './services/bookings';
import * as admin from './services/admin';
import * as cat from './services/adminCatalog';
import { customerDetail, listCustomers, waitingAreas } from './services/adminCustomers';
import { dayBoard, rainForDay } from './services/dayBoard';
import { invoicePdfFor } from './services/invoices';
import mongoose from 'mongoose';
import Job from '../models/Job';
import WhatsAppSetting from '../models/WhatsAppSetting';
import { AppMessage } from './models/customer';
import { retryMessage } from './whatsapp/sender';
import { handSentText, manualWhatsApp } from './whatsapp/manual';
import { TEMPLATES, TemplateKey } from './whatsapp/templates';

type Handler = (req: AuthRequest) => Promise<unknown>;

const who = async (req: AuthRequest): Promise<string> => {
  const u = req.user ? await User.findById(req.user.id).select('name').lean() : null;
  return u?.name ? `admin:${u.name}` : 'admin';
};

const run =
  (fn: Handler, audit?: (req: AuthRequest) => { action: string; summary: string }) =>
  (req: Request, res: Response, next: NextFunction) => {
    const r = req as AuthRequest;
    fn(r)
      .then((body) => {
        if (audit) {
          const a = audit(r);
          const p = r.params;
          const created = (body as { booking?: { ref?: string } } | undefined)?.booking?.ref;
          logAudit(r, {
            action: a.action,
            entityType: p.ref || created ? 'AppBooking' : 'AppSettings',
            entityId: String(p.ref || created || p.id || p.code || p.date || str(r.body?.date) || str(r.body?.phone) || 'app'),
            summary: a.summary,
          });
        }
        if (body === undefined) res.status(204).end();
        else res.json(body);
      })
      .catch(next);
  };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const slotBody = (v: unknown) => {
  const s = (v ?? {}) as Record<string, unknown>;
  const start = parseHhmm(s.start);
  if (!isDateKey(s.date) || start === null) throw new AdminError('Pick a day and a time');
  return { date: s.date, start };
};

export const appAdminRouter = (): Router => {
  const r = Router();
  r.use(authenticateJWT as never, authorizeRoles('admin') as never);

  // ── Inbox and bookings ──────────────────────────────────────────────────────
  // ── App customers (read-only) ───────────────────────────────────────────────
  r.get(
    '/customers',
    run(async (req) => listCustomers({ q: str(req.query.q), page: Number(str(req.query.page)) || 1 }))
  );
  r.get('/waiting-areas', run(async () => waitingAreas()));
  r.get('/customers/:phone', run(async (req) => customerDetail(req.params.phone)));

  r.get('/inbox', run(async () => ({ items: await admin.inbox() })));
  r.get('/inbox/count', run(async () => ({ count: (await admin.inbox()).length })));
  r.get(
    '/bookings',
    run(async (req) => ({ bookings: await admin.bookingsOn(str(req.query.date) || todayKey()) }))
  );
  r.get('/bookings/:ref', run(async (req) => ({ booking: await admin.bookingForAdmin(req.params.ref) })));
  r.get('/bookings/:ref/invoice.pdf', (req: Request, res: Response, next: NextFunction) => {
    invoicePdfFor(req.params.ref)
      .then((inv) => {
        if (!inv) {
          res.status(404).json({ message: 'No invoice yet: the booking is not completed.' });
          return;
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="CleanCruisers-${inv.number.replace(/[^A-Za-z0-9-]/g, '-')}.pdf"`);
        res.send(inv.pdf);
      })
      .catch(next);
  });
  // The admin sent the invoice from their own WhatsApp: it leaves the Inbox.
  r.post(
    '/bookings/:ref/invoice-sent',
    run(
      async (req) => {
        await admin.markInvoiceSent(req.params.ref);
        return { ok: true };
      },
      (req) => ({ action: 'APP_INVOICE_SENT_BY_HAND', summary: `Sent the invoice for ${req.params.ref} on WhatsApp` })
    )
  );
  r.get('/bookings/:ref/workers', run(async (req) => ({ workers: await admin.workerOptions(req.params.ref) })));
  r.get('/bookings/:ref/free-slots', run(async (req) => ({ slots: await admin.nextFreeSlots(req.params.ref, 3) })));

  // ── Decisions (one tap each) ────────────────────────────────────────────────
  r.post(
    '/bookings/:ref/confirm',
    run(
      async (req) => {
        const since = new Date();
        await admin.confirm(req.params.ref, await who(req), str(req.body?.workerId) || undefined);
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_BOOKING_CONFIRMED', summary: `Confirmed app booking ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/offer-time',
    run(
      async (req) => {
        const reason = str(req.body?.reason) || 'noWorker';
        if (!['rain', 'noWorker', 'customerAsked', 'other'].includes(reason)) throw new AdminError('Unknown reason');
        const msg = str(req.body?.message).trim() || null;
        const since = new Date();
        await admin.offerTime(req.params.ref, slotBody(req.body?.slot), reason as never, msg, await who(req));
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_TIME_OFFERED', summary: `Offered another time for ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/rain',
    run(
      async (req) => {
        const since = new Date();
        await admin.rain(req.params.ref, slotBody(req.body?.slot), await who(req));
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_RAIN', summary: `Rain: offered another time for ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/reject',
    run(
      async (req) => {
        const since = new Date();
        await admin.reject(req.params.ref, str(req.body?.reason), await who(req));
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_BOOKING_REJECTED', summary: `Turned down app booking ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/approve-request',
    run(
      async (req) => {
        await admin.approveRequest(req.params.ref, await who(req));
        return { booking: await admin.bookingForAdmin(req.params.ref) };
      },
      (req) => ({ action: 'APP_REQUEST_APPROVED', summary: `Approved customer request on ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/message',
    run(
      async (req) => {
        const since = new Date();
        await admin.messageCustomer(req.params.ref, str(req.body?.text), await who(req), req.body?.whatsapp !== false);
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_CUSTOMER_MESSAGED', summary: `Sent a message on ${req.params.ref}` })
    )
  );
  r.post(
    '/bookings/:ref/decline-request',
    run(
      async (req) => {
        const msg = str(req.body?.message).trim();
        if (!msg) throw new AdminError('Write a message for the customer');
        const since = new Date();
        await admin.declineRequest(req.params.ref, msg, await who(req));
        return { booking: await admin.bookingForAdmin(req.params.ref), whatsapp: await manualWhatsApp(req.params.ref, since) };
      },
      (req) => ({ action: 'APP_REQUEST_DECLINED', summary: `Declined customer request on ${req.params.ref}` })
    )
  );

  // ── Phone bookings ──────────────────────────────────────────────────────────
  r.post(
    '/phone-bookings',
    run(
      async (req) => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const booking = await admin.phoneBooking(
          {
            ...bookingIn(b),
            phone: str(b.phone).trim(),
            name: str(b.name),
            confirmNow: b.confirmNow === true,
            workerId: str(b.workerId) || undefined,
          },
          await who(req)
        );
        return { booking };
      },
      () => ({ action: 'APP_PHONE_BOOKING', summary: 'Created a phone booking' })
    )
  );
  r.get(
    '/availability',
    run(async (req) => {
      const q = req.query;
      if (!isDateKey(q.date) || !CAR_TYPES.includes(q.car as CarType)) throw new AdminError('Pick a day and a car size');
      const extras: Record<string, number> = {};
      for (const part of str(q.extras).split(',').filter(Boolean)) {
        const [id, n] = part.split(':');
        extras[id] = Number(n ?? 1);
      }
      return availability(str(q.serviceId), q.car as CarType, extras, q.date);
    })
  );

  // ── Day board and end of day (G4, G6) ──────────────────────────────────────
  r.get('/day', run(async (req) => dayBoard(str(req.query.date) || todayKey())));
  r.post(
    '/day/rain',
    run(
      async (req) => {
        const refs = Array.isArray(req.body?.refs) ? (req.body.refs as unknown[]).filter((x): x is string => typeof x === 'string') : [];
        if (refs.length === 0) throw new AdminError('Pick the bookings to move');
        return rainForDay(refs, await who(req));
      },
      (req) => ({ action: 'APP_RAIN_DAY', summary: `Rain: offered new times for ${Array.isArray(req.body?.refs) ? req.body.refs.length : 0} bookings` })
    )
  );

  // ── Team ────────────────────────────────────────────────────────────────────
  r.post(
    '/workers/:id/unavailable',
    run(
      async (req) => admin.workerUnavailable(req.params.id, str(req.body?.date), str(req.body?.reason).trim() || undefined),
      (req) => ({ action: 'APP_WORKER_UNAVAILABLE', summary: `Marked worker unavailable on ${str(req.body?.date)}` })
    )
  );
  r.get('/closed-days', run(async () => ({ days: await cat.closedDays() })));
  r.post(
    '/closed-days',
    run(
      async (req) => {
        await admin.closeDay(str(req.body?.date), str(req.body?.reason), await who(req));
        return { days: await cat.closedDays() };
      },
      (req) => ({ action: 'APP_DAY_CLOSED', summary: `Closed ${str(req.body?.date)} for app bookings` })
    )
  );
  r.delete(
    '/closed-days/:date',
    run(async (req) => {
      await admin.reopenDay(req.params.date);
      return { days: await cat.closedDays() };
    })
  );
  r.post(
    '/goodwill',
    run(
      async (req) => {
        const phone = str(req.body?.phone).trim();
        if (!/^[6-9]\d{9}$/.test(phone)) throw new AdminError('Enter a 10-digit mobile number');
        await admin.goodwill(phone, Number(req.body?.amount), str(req.body?.reason), await who(req));
        return { ok: true };
      },
      (req) => ({ action: 'APP_GOODWILL_CREDIT', summary: `Gave ₹${Number(req.body?.amount)} goodwill credit` })
    )
  );

  // ── WhatsApp messages to customers ──────────────────────────────────────────
  r.get(
    '/messages',
    run(async (req) => {
      const status = str(req.query.status);
      const list = await AppMessage.find(['queued', 'sending', 'sent', 'failed'].includes(status) ? { status } : {})
        .sort({ _id: -1 })
        .limit(200)
        .lean();
      const jobs = await Job.find({ _id: { $in: list.map((m) => m.jobId).filter(Boolean) } }).select('app.ref').lean();
      const refOf = new Map(jobs.map((j) => [String(j._id), j.app?.ref ?? '']));
      const s = await WhatsAppSetting.findOne({ settingId: 'global' }).select('useMockApi').lean();
      return {
        testMode: s?.useMockApi ?? true,
        messages: list.map((m) => ({
          id: String(m._id),
          phone: m.phone,
          template: m.template,
          about: TEMPLATES[m.template as TemplateKey]?.about ?? m.template,
          text: m.text,
          // In test mode the team sends it by hand from WhatsApp (wa.me).
          handText: (s?.useMockApi ?? true) ? handSentText(m, m.jobId ? refOf.get(String(m.jobId)) : null) : null,
          ref: m.jobId ? refOf.get(String(m.jobId)) ?? null : null,
          status: m.status,
          mock: m.mock,
          attempts: m.attempts,
          error: m.error ?? '',
          at: (m as unknown as { createdAt: Date }).createdAt,
          sentAt: m.sentAt ?? null,
        })),
      };
    })
  );
  r.post(
    '/messages/:id/retry',
    run(
      async (req) => {
        if (!mongoose.isValidObjectId(req.params.id)) throw new AdminError('Message not found');
        await retryMessage(req.params.id);
        const m = await AppMessage.findById(req.params.id).lean();
        return { status: m?.status, error: m?.error ?? '' };
      },
      () => ({ action: 'APP_MESSAGE_RETRIED', summary: 'Sent a failed WhatsApp message again' })
    )
  );

  // ── Catalog, coupons, settings ──────────────────────────────────────────────
  r.get('/catalog', run(() => cat.adminCatalog()));
  r.put(
    '/catalog/services/:id',
    run(
      async (req) => ({ service: await cat.updateService(req.params.id, req.body ?? {}) }),
      (req) => ({ action: 'APP_SERVICE_UPDATED', summary: `Updated service ${req.params.id}` })
    )
  );
  r.put(
    '/catalog/plans/:id',
    run(
      async (req) => ({ plan: await cat.updatePlan(req.params.id, req.body ?? {}) }),
      (req) => ({ action: 'APP_PLAN_UPDATED', summary: `Updated plan ${req.params.id}` })
    )
  );
  r.get('/coupons', run(async () => ({ coupons: await cat.coupons() })));
  r.post(
    '/coupons',
    run(
      async (req) => ({ coupon: await cat.createCoupon(req.body ?? {}) }),
      () => ({ action: 'APP_COUPON_CREATED', summary: 'Created a coupon' })
    )
  );
  r.put(
    '/coupons/:code',
    run(
      async (req) => ({ coupon: await cat.updateCoupon(req.params.code, req.body ?? {}) }),
      (req) => ({ action: 'APP_COUPON_UPDATED', summary: `Updated coupon ${req.params.code}` })
    )
  );
  r.get('/settings', run(async () => ({ settings: await cat.getAppSettings() })));
  r.put(
    '/settings',
    run(
      async (req) => ({ settings: await cat.updateAppSettings(req.body ?? {}) }),
      () => ({ action: 'APP_SETTINGS_UPDATED', summary: 'Updated customer-app settings' })
    )
  );

  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AdminError) {
      res.status(409).json({ message: err.message });
      return;
    }
    if (err instanceof ApiError) {
      res.status(err.status).json({ message: err.message, code: err.code, details: err.details });
      return;
    }
    console.error('[app admin]', err);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  });
  return r;
};

