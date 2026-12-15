// S5: WhatsApp messages from the CleanCruisers number (approved templates),
// the GST invoice PDF and its signed link, plan reminders and the admin's
// WhatsApp alert. Meta's API is replaced by a fake; local throw-away DB.

process.env.APP_AUTH_DEV = 'true';
process.env.PUBLIC_BASE_URL = 'https://shinestaff.example.invalid';

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { useTestDb } from '../helpers/db';
import User from '../../src/models/User';
import Job from '../../src/models/Job';
import Settings from '../../src/models/Settings';
import WhatsAppSetting from '../../src/models/WhatsAppSetting';
import { appRouter } from '../../src/app/routes';
import { appAdminRouter } from '../../src/app/adminRoutes';
import { istDate, setClockForTests } from '../../src/app/time';
import { seedAppData } from '../../src/app/seed/seedAppData';
import { AppMessage } from '../../src/app/models/customer';
import { AppSettings } from '../../src/app/models/AppSettings';
import * as admin from '../../src/app/services/admin';
import { processMessageQueue, setFetchForTests } from '../../src/app/whatsapp/sender';
import { renderTemplate, TEMPLATES, paramCount, TemplateKey } from '../../src/app/whatsapp/templates';
import { handSentText } from '../../src/app/whatsapp/manual';
import { queueAdminWhatsApp, queuePlanEndingReminders } from '../../src/app/whatsapp/reminders';
import { invoiceCode, invoiceData, invoiceRows, invoiceSig, invoiceUrl, refOfInvoiceCode, rupeesInWords, stateOfPincode, taxSplit } from '../../src/app/invoice/invoice';

useTestDb();

const tue = '2026-11-24';
const server = express().use(express.json()).use('/api/app/v1', appRouter()).use('/api/app-admin', appAdminRouter());
let phone = '9876543210';
let adminToken = '';
let nowT: Date;
const sent: Array<{ url: string; body: any }> = [];

const app = (method: 'get' | 'post' | 'put', path: string, body?: object) =>
  request(server)[method](`/api/app/v1${path}`).set('Authorization', `Bearer dev:${phone}`).send(body);

const book = async (o: { pincode?: string; recipient?: object; start?: string; day?: string } = {}) => {
  phone = '9876543210';
  await app('put', '/me', { name: 'Rahul' });
  const a = await app('post', '/addresses', { flat: 'B-12', area: 'Pocket C, Janakpuri', pincode: o.pincode ?? '110058' });
  const res = await app('post', '/bookings', {
    serviceId: 'wash-full',
    car: { type: 'hatchback', model: 'Swift' },
    slot: { date: o.day ?? tue, start: o.start ?? '09:00' },
    addressId: a.body.id,
    recipient: o.recipient ?? null,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.booking.ref as string;
};
const finish = async (ref: string) => {
  await admin.confirm(ref);
  await admin.onTheWay(ref);
  await admin.start(ref);
  return admin.complete(ref, 'upi');
};
const live = () =>
  WhatsAppSetting.updateOne(
    { settingId: 'global' },
    { $set: { useMockApi: false, cleanCruisersPhoneNumberId: '1234567890', cleanCruisersAccessToken: 'test-token' } },
    { upsert: true }
  );

beforeEach(async () => {
  nowT = istDate('2026-11-23', 600);
  setClockForTests(() => nowT);
  sent.length = 0;
  setFetchForTests(async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ messages: [{ id: `wamid.${sent.length}` }] }) };
  });
  await seedAppData();
  const a = await User.create({ name: 'Owner', email: 'o@test.invalid', password: 'x', role: 'admin', company: 'Both', phone: '9000000009' });
  adminToken = jwt.sign({ id: String(a._id) }, process.env.JWT_SECRET!);
  for (const id of ['w2', 'w3']) {
    await User.create({ name: id, email: `${id}@test.invalid`, password: 'x', role: 'worker', company: 'CleanCruisers', phone: '9000000000' });
  }
});

afterAll(() => {
  setClockForTests(null);
  setFetchForTests(null);
});

describe('templates', () => {
  it('every template has a Meta name and numbered parameters', () => {
    for (const k of Object.keys(TEMPLATES) as TemplateKey[]) {
      expect(TEMPLATES[k].meta).toMatch(/^cc_[a-z_]+$/);
      expect(paramCount(k)).toBeGreaterThan(0);
    }
    expect(renderTemplate('missed', ['CC-1', 'There is no fee this time.'])).toBe(
      '⚠️ *We could not reach you*\n\n' +
        'Our expert could not reach you or the car for your CleanCruisers booking CC-1.\n' +
        'There is no fee this time.\n\n' +
        'You can book a new time in the CleanCruisers app.'
    );
  });

  it("follow Meta's template rules", () => {
    for (const k of Object.keys(TEMPLATES) as TemplateKey[]) {
      const body = TEMPLATES[k].body;
      // A body can't start or end with a variable, and is at most 1024 characters.
      expect(body).not.toMatch(/^\{\{\d+\}\}/);
      expect(body).not.toMatch(/\{\{\d+\}\}$/);
      expect(body.length).toBeLessThanOrEqual(1024);
      // Variables are numbered 1, 2, 3… without gaps.
      const nums = [...new Set((body.match(/\{\{(\d+)\}\}/g) ?? []).map((x) => Number(x.slice(2, -2))))].sort((a, b) => a - b);
      expect(nums).toEqual(nums.map((_, i) => i + 1));
    }
  });
});

describe('sending', () => {
  it('confirm queues the template with its parameters; test mode logs it as a test send', async () => {
    const ref = await book();
    await admin.confirm(ref);
    const m = (await AppMessage.findOne({ template: 'booking_confirmed' }).lean())!;
    expect(m.params).toEqual(['Exterior + Interior Wash', 'Hatchback Swift', 'Tue, 24 Nov', '9:00 AM', 'B-12, Pocket C, Janakpuri', '449', ref]);
    expect(m.text).toBe(
      '✅ *Booking confirmed*\n\n' +
        '🚗 Exterior + Interior Wash · Hatchback Swift\n' +
        '📅 Tue, 24 Nov · expert arrives at 9:00 AM\n' +
        '📍 B-12, Pocket C, Janakpuri\n\n' +
        '💰 Estimated bill: *₹449*\n' +
        'Pay after the service, by cash or UPI.\n\n' +
        `Booking ID: ${ref}\n` +
        'Need to change something? Open the CleanCruisers app.'
    );
    expect(await processMessageQueue()).toBe(1);
    expect(await AppMessage.findById(m._id).lean()).toMatchObject({ status: 'sent', mock: true, attempts: 1 });
    expect(sent).toHaveLength(0);
  });

  it('live: the approved template goes to Meta from the CleanCruisers number', async () => {
    await live();
    const ref = await book();
    await admin.confirm(ref);
    await processMessageQueue();
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://graph.facebook.com/v17.0/1234567890/messages');
    expect(sent[0].body).toMatchObject({
      to: '919876543210',
      type: 'template',
      template: { name: 'cc_booking_confirmed', language: { code: 'en' } },
    });
    expect(sent[0].body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual([
      'Exterior + Interior Wash',
      'Hatchback Swift',
      'Tue, 24 Nov',
      '9:00 AM',
      'B-12, Pocket C, Janakpuri',
      '449',
      ref,
    ]);
    expect(await AppMessage.findOne({ template: 'booking_confirmed' }).lean()).toMatchObject({ status: 'sent', mock: false, providerId: 'wamid.1' });
  });

  it('the invoice goes with the PDF as a signed link', async () => {
    await live();
    const ref = await book();
    await finish(ref);
    await processMessageQueue();
    const inv = sent.find((x) => x.body.template.name === 'cc_invoice')!;
    const header = inv.body.template.components[0];
    expect(header.type).toBe('header');
    expect(header.parameters[0].document.link).toBe(`https://shinestaff.example.invalid/api/app/v1/i/${invoiceCode(ref)}`);
    expect(inv.body.template.components[1].parameters.map((p: { text: string }) => p.text)).toEqual(['CC/26-27/000001', ref, '449', '22']);
  });

  it('test mode: the invoice message to send by hand carries the PDF link and no emoji', async () => {
    const ref = await book();
    await finish(ref);
    const m = (await AppMessage.findOne({ template: 'invoice' }).lean())!;
    expect(m.text).toContain('🧾 GST invoice CC/26-27/000001 · booking');
    expect(m.text).not.toContain('Invoice (PDF)'); // the Meta template itself has the PDF as a header
    const hand = handSentText(m, ref);
    expect(hand.startsWith('*Your car is ready!*\nThank you for choosing CleanCruisers.\n\nGST invoice CC/26-27/000001')).toBe(true);
    expect(hand.endsWith(`\n\nInvoice (PDF): https://shinestaff.example.invalid/api/app/v1/i/${invoiceCode(ref)}`)).toBe(true);
    const c = (await AppMessage.findOne({ template: 'booking_confirmed' }).lean())!;
    const cHand = handSentText(c, ref);
    expect(cHand).toContain('*Booking confirmed*\n\nExterior + Interior Wash');
    expect(cHand).toContain('Estimated bill: *₹449*');
    expect(cHand).not.toMatch(/\p{Extended_Pictographic}|\uFE0F/u);
  });

  it('a failed send retries up to 3 times; the admin can send it again', async () => {
    await live();
    setFetchForTests(async () => ({ ok: false, json: async () => ({ error: { message: 'Template not approved' } }) }));
    const ref = await book();
    await admin.confirm(ref);
    await processMessageQueue();
    const m = (await AppMessage.findOne({ template: 'booking_confirmed' }).lean())!;
    expect(m).toMatchObject({ status: 'failed', attempts: 1, error: 'Template not approved' });
    expect(m.nextTryAt).not.toBeNull();
    expect(await processMessageQueue()).toBe(0); // not due yet

    const list = (await request(server).get('/api/app-admin/messages?status=failed').set('Authorization', `Bearer ${adminToken}`)).body;
    expect(list.testMode).toBe(false);
    expect(list.messages[0]).toMatchObject({ ref, about: 'Booking confirmed', error: 'Template not approved' });

    setFetchForTests(async () => ({ ok: true, json: async () => ({ messages: [{ id: 'wamid.ok' }] }) }));
    const r = await request(server).post(`/api/app-admin/messages/${m._id}/retry`).set('Authorization', `Bearer ${adminToken}`);
    expect(r.body.status).toBe('sent');
  });

  it('live without the number set up fails with a clear reason', async () => {
    await WhatsAppSetting.updateOne({ settingId: 'global' }, { $set: { useMockApi: false } }, { upsert: true });
    const ref = await book();
    await admin.confirm(ref);
    await processMessageQueue();
    expect((await AppMessage.findOne().lean())?.error).toContain('WhatsApp is not set up');
  });

  it('the person at the car is told too when the booker asked for it', async () => {
    const ref = await book({ recipient: { name: 'Asha', phone: '9811100000', notify: true, consentAt: '2026-11-23T10:00:00+05:30' } });
    await admin.confirm(ref);
    const to = (await AppMessage.find({ template: 'booking_confirmed' }).lean()).map((m) => m.phone).sort();
    expect(to).toEqual(['9811100000', '9876543210']);
  });

  it('new app bookings also alert the admin phone on WhatsApp', async () => {
    await Settings.create({ settingsId: 'global', adminAlertPhone: '+91 98111 22233' });
    await queueAdminWhatsApp({ type: 'APP_REQUEST', ref: 'CC-1', message: 'New app booking CC-1: 2026-11-24 9:00 AM' });
    expect(await AppMessage.findOne({ template: 'admin_alert' }).lean()).toMatchObject({
      phone: '9811122233',
      params: ['New app booking CC-1: 2026-11-24 9:00 AM'],
    });
  });
});

describe('GST invoice', () => {
  it('the PDF opens only with the right signature, and only after completion', async () => {
    const ref = await book();
    const before = await request(server).get(`/api/app/v1/invoices/${ref}.pdf?sig=${invoiceSig(ref)}`);
    expect(before.status).toBe(404);
    const done = await finish(ref);
    expect(done.invoice?.url).toBe(`https://shinestaff.example.invalid/api/app/v1/i/${invoiceCode(ref)}`);
    expect((await request(server).get(`/api/app/v1/i/${invoiceCode(ref)}`)).status).toBe(200);
    expect((await request(server).get(`/api/app/v1/i/${ref}-wrongwrongwrong1`)).status).toBe(404);
    expect((await request(server).get(`/api/app/v1/i/${ref}`)).status).toBe(404);
    expect((await request(server).get(`/api/app/v1/invoices/${ref}.pdf?sig=wrongwrongwrongwrongwrongwrong12`)).status).toBe(404);
    const pdf = await request(server).get(`/api/app/v1/invoices/${ref}.pdf?sig=${invoiceSig(ref)}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const forAdmin = await request(server).get(`/api/app-admin/bookings/${ref}/invoice.pdf`).set('Authorization', `Bearer ${adminToken}`);
    expect(forAdmin.status).toBe(200);
  });

  it('same state: CGST + SGST; another state: IGST; without GST details: a receipt', async () => {
    await AppSettings.updateOne({ settingsId: 'app' }, { $set: { gstin: '07AABCC1234D1Z5', legalName: 'CleanCruisers Pvt Ltd', sacCode: '999729' } });
    const s = (await AppSettings.findOne({ settingsId: 'app' }))!;
    const delhi = await book();
    await finish(delhi);
    const d = invoiceData((await Job.findOne({ 'app.ref': delhi }))!, s, 'Rahul');
    expect(d).toMatchObject({ title: 'Tax Invoice', total: 449, taxable: 380.5, placeOfSupply: 'Delhi (07)', payment: 'Paid by UPI', sac: '999729' });
    expect(d.tax).toEqual([
      { name: 'CGST', rate: 9, amount: 34.25 },
      { name: 'SGST', rate: 9, amount: 34.25 },
    ]);
    expect(d.inWords).toBe('Four Hundred Forty Nine Rupees Only');

    const noida = await book({ pincode: '201301', day: '2026-11-25' });
    await finish(noida);
    const n = invoiceData((await Job.findOne({ 'app.ref': noida }))!, s, 'Rahul');
    expect(n.placeOfSupply).toBe('Uttar Pradesh (09)');
    expect(n.tax).toEqual([{ name: 'IGST', rate: 18, amount: 68.49 }]);
    expect(n.taxable + n.tax[0].amount).toBeCloseTo(449, 2);

    await AppSettings.updateOne({ settingsId: 'app' }, { $set: { gstin: '' } });
    const r = invoiceData((await Job.findOne({ 'app.ref': delhi }))!, (await AppSettings.findOne({ settingsId: 'app' }))!, 'Rahul');
    expect(r.gstReady).toBe(false);
    expect(r.title).toContain('Receipt');
  });

  it('CGST and SGST are always equal and the lines add up', () => {
    for (const total of [1, 99, 449, 649, 1399, 12345]) {
      const t = taxSplit(total, 18, true);
      expect(t.tax[0].amount).toBe(t.tax[1].amount);
      expect(Math.round((t.taxable + t.tax[0].amount * 2) * 100)).toBe(total * 100);
    }
  });

  it('invoice table rows add up to the bill totals to the paisa', () => {
    const cents = (n: number) => Math.round(n * 100);
    const items = [
      { text: 'Premium wash', qty: 1, amount: 649 },
      { text: 'Tyre shine', qty: 2, amount: 198 },
      { text: 'Late cancellation fee', qty: 1, amount: 50, noDiscount: true },
    ];
    for (const same of [true, false]) {
      for (const discount of [0, 1, 37, 100, 333]) {
        const total = 649 + 198 + 50 - discount;
        const t = taxSplit(total, 18, same);
        const rows = invoiceRows(items, discount, total, t.taxable, t.tax, 18);
        expect(rows).toHaveLength(3);
        expect(rows.reduce((s, r) => s + cents(r.total), 0)).toBe(cents(total));
        expect(rows.reduce((s, r) => s + cents(r.discount), 0)).toBe(cents(discount));
        expect(rows.reduce((s, r) => s + cents(r.taxable), 0)).toBe(cents(t.taxable));
        t.tax.forEach((x, k) => expect(rows.reduce((s, r) => s + cents(r.tax[k]), 0)).toBe(cents(x.amount)));
        expect(rows[2].discount).toBe(0); // no discount on the late fee
        for (const r of rows) {
          expect(cents(r.taxable) + r.tax.reduce((s, x) => s + cents(x), 0)).toBe(cents(r.total));
          if (same) expect(r.tax[0]).toBe(r.tax[1]);
        }
      }
    }
    expect(invoiceRows(items, 0, 897, 760.17, [{ name: 'IGST', rate: 18, amount: 136.83 }], 18)[1].rate).toBe(99);
  });

  it('amounts in words and states of pincodes', () => {
    expect(rupeesInWords(1449)).toBe('One Thousand Four Hundred Forty Nine Rupees Only');
    expect(rupeesInWords(125000)).toBe('One Lakh Twenty Five Thousand Rupees Only');
    expect(stateOfPincode('122002')).toBe('06');
    expect(stateOfPincode('201301')).toBe('09');
    expect(stateOfPincode('110058')).toBe('07');
  });
});

describe('plan ending reminder', () => {
  it('3 days before the end, once', async () => {
    phone = '9876543210';
    const a = await app('post', '/addresses', { flat: 'B-12', area: 'Pocket C, Janakpuri', pincode: '110058' });
    const bought = await app('post', '/plans', {
      clientRef: 'PL-1',
      planId: 'monthly-3',
      car: { type: 'hatchback', model: 'Swift' },
      addressId: a.body.id,
      firstVisit: { date: tue, start: '09:00' },
    });
    await finish(bought.body.booking.ref);
    // Plan runs 24 Nov – 23 Dec; the reminder is due on 20 Dec.
    nowT = istDate('2026-12-20', 600);
    expect(await queuePlanEndingReminders()).toBe(1);
    expect(await queuePlanEndingReminders()).toBe(0);
    expect((await AppMessage.findOne({ template: 'plan_ending' }).lean())?.params).toEqual(['Complete Care', 'Wed, 23 Dec', '2']);
  });
});

describe('GST in the app bill', () => {
  it('Delhi customer: CGST + SGST; Noida customer: IGST, same as the invoice', async () => {
    await AppSettings.updateOne({ settingsId: 'app' }, { $set: { gstin: '07AABCC1234D1Z5' } });
    phone = '9876543210';
    const a1 = await app('post', '/addresses', { flat: 'B-12', area: 'Pocket C, Janakpuri', pincode: '110058' });
    const a2 = await app('post', '/addresses', { flat: 'C-4', area: 'Sector 62, Noida', pincode: '201301' });
    const q = async (addressId: string) =>
      (await app('post', '/quote', { serviceId: 'wash-full', car: { type: 'hatchback', model: '' }, slot: { date: tue, start: '09:00' }, addressId: addressId }))
        .body.quote.bill.gst;
    expect(await q(a1.body.id)).toEqual({ taxable: 381, cgst: 34, sgst: 34, rate: 18 });
    expect(await q(a2.body.id)).toEqual({ taxable: 381, cgst: 0, sgst: 0, igst: 68, rate: 18 });
  });
});

describe('invoice link and the "invoice not sent" safety net', () => {
  it('short code: only the right signature opens it; the website link when INVOICE_LINK_BASE is set', () => {
    const code = invoiceCode('CC-ABC12345');
    expect(code).toMatch(/^CC-ABC12345-[A-Za-z0-9_-]{16}$/);
    expect(refOfInvoiceCode(code)).toBe('CC-ABC12345');
    expect(refOfInvoiceCode(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(refOfInvoiceCode('CC-OTHER123' + code.slice(11))).toBeNull();
    expect(refOfInvoiceCode('short')).toBeNull();
    expect(refOfInvoiceCode(undefined)).toBeNull();
    process.env.INVOICE_LINK_BASE = 'https://cleancruisers.in/invoice/';
    try {
      expect(invoiceUrl('CC-ABC12345')).toBe(`https://cleancruisers.in/invoice/${code}`);
    } finally {
      delete process.env.INVOICE_LINK_BASE;
    }
    expect(invoiceSig('CC-ABC12345').startsWith(code.slice(-16))).toBe(true);
  });

  it('test mode: a finished booking waits in the Inbox until the invoice is sent; alerts start after 5 minutes', async () => {
    const { remindWaitingItems } = await import('../../src/app/inboxReminders');
    const ref = await book();
    nowT = istDate(tue, 600);
    await finish(ref);
    const items = await admin.inbox();
    const it = items.find((i) => i.kind === 'invoiceNotSent')!;
    expect(it.booking.ref).toBe(ref);
    expect(it.whatsapp?.phone).toBe(`91${phone}`);
    expect(it.whatsapp?.text).toContain(`/api/app/v1/i/${invoiceCode(ref)}`);
    expect(it.whatsapp?.text).not.toMatch(/\p{Extended_Pictographic}/u);

    nowT = istDate(tue, 604);
    expect(await remindWaitingItems()).toBe(0);
    nowT = istDate(tue, 605);
    expect(await remindWaitingItems()).toBe(1);
    nowT = istDate(tue, 610);
    expect(await remindWaitingItems()).toBe(0); // next one 15 minutes later
    nowT = istDate(tue, 620);
    expect(await remindWaitingItems()).toBe(1);

    const res = await request(server).post(`/api/app-admin/bookings/${ref}/invoice-sent`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect((await admin.inbox()).some((i) => i.kind === 'invoiceNotSent')).toBe(false);
    nowT = istDate(tue, 640);
    expect(await remindWaitingItems()).toBe(0);
  });

  it('when the server sends WhatsApp itself, only a failed invoice message shows up', async () => {
    await live();
    const ref = await book();
    nowT = istDate(tue, 600);
    await finish(ref);
    expect((await admin.inbox()).some((i) => i.kind === 'invoiceNotSent')).toBe(false);
    await AppMessage.updateOne({ template: 'invoice' }, { $set: { status: 'failed' } });
    expect((await admin.inbox()).find((i) => i.kind === 'invoiceNotSent')?.booking.ref).toBe(ref);
  });

  it('marking an invoice as sent needs an invoice and an admin', async () => {
    const ref = await book();
    const early = await request(server).post(`/api/app-admin/bookings/${ref}/invoice-sent`).set('Authorization', `Bearer ${adminToken}`);
    expect(early.status).toBe(409);
    expect((await request(server).post(`/api/app-admin/bookings/${ref}/invoice-sent`)).status).toBe(401);
  });
});
