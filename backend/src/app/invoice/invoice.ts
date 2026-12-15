// GST invoice for a completed app booking (parity spec I4): what it says
// (pure, tested), the PDF, and a signed link the customer and WhatsApp can
// open without logging in.
//
// Tax: bill amounts include GST. The supplier's state comes from the GSTIN
// (first two digits); the customer's state from the service pincode. Same
// state: CGST + SGST; different state (e.g. a Delhi GSTIN serving Noida or
// Gurugram): IGST. ASSUMPTION to confirm with the CA, together with the SAC
// code and whether the prices include GST.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { jwtSecret } from '../../config/secrets';
import { IJob } from '../../models/Job';
import { IAppSettings } from '../models/AppSettings';
import { Bill } from '../rules/pricing';
import { ist } from '../time';

// ── Signed link ───────────────────────────────────────────────────────────────

// INVOICE_LINK_SECRET keeps links sent on WhatsApp working even if the login
// secret (JWT_SECRET) is changed; without it the key comes from JWT_SECRET.
const linkKey = (): Buffer =>
  crypto
    .createHmac('sha256', process.env.INVOICE_LINK_SECRET || jwtSecret())
    .update('cleancruisers-invoice-link')
    .digest();

export const invoiceSig = (ref: string): string =>
  crypto.createHmac('sha256', linkKey()).update(ref).digest('base64url').slice(0, 32);

export const verifyInvoiceSig = (ref: string, sig: unknown): boolean => {
  if (typeof sig !== 'string' || sig.length !== 32) return false;
  return crypto.timingSafeEqual(Buffer.from(invoiceSig(ref)), Buffer.from(sig));
};

/** Length of the signature in the short link (96 bits: not guessable). */
export const SHORT_SIG_LENGTH = 16;

const base = (v: string | undefined) => (v ?? '').trim().replace(/\/+$/, '');

/** The short code in an invoice link: the booking ID and a signature. */
export const invoiceCode = (ref: string): string => `${ref}-${invoiceSig(ref).slice(0, SHORT_SIG_LENGTH)}`;

/** The booking ID of a short invoice code, or null when its signature is wrong. */
export const refOfInvoiceCode = (code: unknown): string | null => {
  if (typeof code !== 'string' || code.length < SHORT_SIG_LENGTH + 2) return null;
  const sig = code.slice(-SHORT_SIG_LENGTH);
  const ref = code.slice(0, -SHORT_SIG_LENGTH - 1);
  if (code[code.length - SHORT_SIG_LENGTH - 1] !== '-' || !ref) return null;
  const want = invoiceSig(ref).slice(0, SHORT_SIG_LENGTH);
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig.padEnd(SHORT_SIG_LENGTH).slice(0, SHORT_SIG_LENGTH))) ? ref : null;
};

/** The server's own link to the invoice PDF (WhatsApp fetches the PDF from here). */
export const invoiceFileUrl = (ref: string): string =>
  `${base(process.env.PUBLIC_BASE_URL)}/api/app/v1/i/${invoiceCode(ref)}`;

/**
 * The link customers see (app, WhatsApp text): on the website when
 * INVOICE_LINK_BASE is set (e.g. https://cleancruisers.in/invoice, which the
 * website passes on to this server), else the server's own link.
 */
export const invoiceUrl = (ref: string): string => {
  const site = base(process.env.INVOICE_LINK_BASE);
  return site ? `${site}/${invoiceCode(ref)}` : invoiceFileUrl(ref);
};

// ── States ────────────────────────────────────────────────────────────────────

const STATES: Record<string, string> = {
  '06': 'Haryana',
  '07': 'Delhi',
  '09': 'Uttar Pradesh',
  '08': 'Rajasthan',
  '03': 'Punjab',
  '04': 'Chandigarh',
};

/** The business's GST state: the GSTIN's first two digits (Delhi until one is set). */
export const sellerState = (gstin: string | undefined): string => {
  const g = (gstin ?? '').trim().toUpperCase();
  return /^[0-9A-Z]{15}$/.test(g) ? g.slice(0, 2) : '07';
};

/** Same GST state as the business? (Unknown pincode: treated as the same.) */
export const sameGstState = (gstin: string | undefined, pincode: string | undefined): boolean => {
  const seller = sellerState(gstin);
  return (stateOfPincode(pincode) ?? seller) === seller;
};

/** GST state code of an Indian pincode (Delhi NCR and neighbours), or null. */
export const stateOfPincode = (pin: string | undefined): string | null => {
  const p = (pin ?? '').trim();
  if (!/^\d{6}$/.test(p)) return null;
  const two = Number(p.slice(0, 2));
  if (two === 11) return '07';
  if (two === 12 || two === 13) return '06';
  if (two >= 20 && two <= 28) return '09';
  if (two >= 30 && two <= 34) return '08';
  if (two === 14 || two === 15) return p.startsWith('160') ? '04' : '03';
  return null;
};

// ── Amount in words (Indian system) ───────────────────────────────────────────

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const twoDigits = (n: number): string => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const threeDigits = (n: number): string =>
  [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? twoDigits(n % 100) : ''].filter(Boolean).join(' ');

export const rupeesInWords = (amount: number): string => {
  let n = Math.round(amount);
  if (n === 0) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000);
  n %= 1_00_00_000;
  const lakh = Math.floor(n / 1_00_000);
  n %= 1_00_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return `${parts.join(' ')} Rupees Only`;
};

// ── Tax lines ─────────────────────────────────────────────────────────────────

const paise = (n: number) => Math.round(n * 100) / 100;

/**
 * Splits a GST-inclusive total into the taxable value and the tax lines, in
 * rupees and paise. CGST and SGST are always equal; the taxable value takes
 * the rounding, so the lines add up to the total exactly.
 */
export const taxSplit = (
  total: number,
  rate: number,
  sameState: boolean
): { taxable: number; tax: Array<{ name: string; rate: number; amount: number }> } => {
  const base = (total * 100) / (100 + rate);
  if (sameState) {
    const half = paise((base * rate) / 200);
    return {
      taxable: paise(total - 2 * half),
      tax: [
        { name: 'CGST', rate: rate / 2, amount: half },
        { name: 'SGST', rate: rate / 2, amount: half },
      ],
    };
  }
  const igst = paise((base * rate) / 100);
  return { taxable: paise(total - igst), tax: [{ name: 'IGST', rate, amount: igst }] };
};

// ── Rows of the item table ────────────────────────────────────────────────────

export interface InvoiceRow {
  text: string;
  qty: number;
  rate: number; // per unit, GST-inclusive
  gross: number; // qty × rate
  discount: number; // this row's share of the bill's discounts
  taxable: number;
  tax: number[]; // in the order of InvoiceData.tax (CGST, SGST or IGST)
  total: number; // gross − discount
}

/**
 * The item table: each billed line with its share of the discounts and of
 * the tax. Discounts are shared in proportion to the amounts; the last row
 * takes the rounding, so every column adds up to the bill's own totals
 * (`total`, `taxable`, `tax`) to the paisa.
 */
export const invoiceRows = (
  items: Array<{ text: string; qty: number; amount: number; noDiscount?: boolean }>,
  discountTotal: number,
  total: number,
  taxable: number,
  tax: Array<{ name: string; rate: number; amount: number }>,
  rate: number
): InvoiceRow[] => {
  const p = (n: number) => Math.round(n * 100); // to paise
  const lines = items.filter((i) => i.amount > 0);
  if (!lines.length) return [];
  const want = { total: p(total), taxable: p(taxable), tax: tax.map((t) => p(t.amount)) };
  // Discounts go on the services only (not on a late cancellation fee).
  const shared = lines.filter((i) => !i.noDiscount);
  const sharedSum = shared.reduce((s, i) => s + p(i.amount), 0);
  const discount = Math.min(p(discountTotal), sharedSum);
  const lastShared = shared[shared.length - 1];
  const rows: InvoiceRow[] = [];
  let used = { discount: 0, total: 0, taxable: 0, tax: tax.map(() => 0) };
  lines.forEach((i, k) => {
    const last = k === lines.length - 1;
    const gross = p(i.amount);
    const disc = i.noDiscount
      ? 0
      : i === lastShared
        ? discount - used.discount
        : Math.round((discount * gross) / sharedSum);
    const net = last ? want.total - used.total : gross - disc;
    let taxes: number[];
    if (last) taxes = want.tax.map((t, x) => t - used.tax[x]);
    else {
      const base = (net * 100) / (100 + rate);
      taxes = tax.length === 2 ? [Math.round((base * rate) / 200), Math.round((base * rate) / 200)] : [Math.round((base * rate) / 100)];
    }
    const lineTaxable = last ? want.taxable - used.taxable : net - taxes.reduce((s, t) => s + t, 0);
    used = {
      discount: used.discount + disc,
      total: used.total + net,
      taxable: used.taxable + lineTaxable,
      tax: used.tax.map((t, x) => t + taxes[x]),
    };
    const qty = Math.max(1, i.qty || 1);
    rows.push({
      text: i.text,
      qty,
      rate: paise(i.amount / qty),
      gross: gross / 100,
      discount: disc / 100,
      taxable: lineTaxable / 100,
      tax: taxes.map((t) => t / 100),
      total: net / 100,
    });
  });
  return rows;
};

// ── What the invoice says ─────────────────────────────────────────────────────

export const SUPPORT_EMAIL = 'cleancruisers.in@gmail.com';

export interface InvoiceData {
  number: string;
  date: string; // YYYY-MM-DD (day of completion, IST)
  bookingRef: string;
  title: string; // 'Tax Invoice', or a receipt while GST details are missing
  gstReady: boolean;
  seller: { name: string; address: string; gstin: string; stateCode: string; stateName: string };
  buyer: { name: string; phone: string; address: string; stateCode: string; stateName: string };
  placeOfSupply: string;
  sac: string;
  rate: number; // GST %
  rows: InvoiceRow[];
  link: string; // the customer's link to this invoice (the QR code)
  supportWhatsApp: string;
  pincode: string;
  lines: Array<{ text: string; amount: number }>; // GST-inclusive, as billed
  discounts: Array<{ text: string; amount: number }>;
  lateFee: number;
  total: number;
  taxable: number;
  tax: Array<{ name: string; rate: number; amount: number }>;
  inWords: string;
  payment: string;
  serviceDate: string;
  car: string;
}

const DISCOUNT_NAMES: Record<string, string> = { coupon: 'Coupon', auto: 'Offer', credit: 'CleanCredit used', plan: 'Plan visit' };

export const invoiceData = (j: IJob, s: IAppSettings, buyerName: string): InvoiceData => {
  const a = j.app!;
  const bill = a.bill as Bill;
  const gstin = (s.gstin ?? '').trim().toUpperCase();
  const gstReady = /^[0-9A-Z]{15}$/.test(gstin) && Boolean(s.legalName?.trim()) && Boolean(s.sacCode?.trim());
  // Same rule as the bill in the app (sameGstState), so both always agree.
  const seller = sellerState(s.gstin);
  const buyerState = stateOfPincode(a.address?.pincode) ?? seller;
  const split = taxSplit(bill.total, s.gstRate, buyerState === seller);
  const tax = split.tax;
  const stateName = (c: string) => STATES[c] ?? `State ${c}`;
  const done = j.completedAt ? ist(new Date(j.completedAt)).key : j.date!;
  const lateFee = bill.lateCancelFee ?? 0;
  const rows = invoiceRows(
    [
      ...(bill.items ?? []).map((i) => ({ text: i.name, qty: i.qty, amount: i.amount })),
      ...(lateFee > 0 ? [{ text: 'Late cancellation fee (earlier booking)', qty: 1, amount: lateFee, noDiscount: true }] : []),
    ],
    (bill.discounts ?? []).reduce((sum, d) => sum + d.amount, 0),
    bill.total,
    split.taxable,
    tax,
    s.gstRate
  );
  return {
    rate: s.gstRate,
    rows,
    link: invoiceUrl(a.ref),
    supportWhatsApp: (s.supportWhatsApp ?? '').trim(),
    pincode: a.address?.pincode ?? '',
    number: a.invoice?.number ?? '',
    date: done,
    bookingRef: a.ref,
    title: gstReady ? 'Tax Invoice' : 'Receipt (GST details not set up yet)',
    gstReady,
    seller: {
      name: s.legalName?.trim() || 'CleanCruisers',
      address: s.invoiceAddress?.trim() || '',
      gstin: gstReady ? gstin : '',
      stateCode: seller,
      stateName: stateName(seller),
    },
    buyer: {
      name: buyerName || 'Customer',
      phone: a.phone,
      address: a.address?.line ?? '',
      stateCode: buyerState,
      stateName: stateName(buyerState),
    },
    placeOfSupply: `${stateName(buyerState)} (${buyerState})`,
    sac: s.sacCode?.trim() || '',
    lines: (bill.items ?? []).map((i) => ({ text: i.qty > 1 ? `${i.name} × ${i.qty}` : i.name, amount: i.amount })),
    discounts: (bill.discounts ?? []).map((d) => ({
      text: d.kind === 'coupon' && d.code ? `Coupon ${d.code}` : d.name || DISCOUNT_NAMES[d.kind] || 'Discount',
      amount: d.amount,
    })),
    lateFee: bill.lateCancelFee ?? 0,
    total: bill.total,
    taxable: split.taxable,
    tax,
    inWords: rupeesInWords(bill.total),
    payment:
      j.paymentStatus === 'received'
        ? `Paid by ${j.paymentMode === 'upi_online' ? 'UPI' : 'cash'}`
        : 'To be paid after the service (cash or UPI)',
    serviceDate: j.date!,
    car: `${a.carModel ? `${a.carModel}, ` : ''}${a.carType}`,
  };
};

// ── PDF ───────────────────────────────────────────────────────────────────────

// Manrope (the app's font, SIL Open Font License, see assets/fonts/OFL.txt)
// has the ₹ sign; PDF's built-in Helvetica doesn't. backend/assets/fonts sits
// three levels above both src/app/invoice and dist/app/invoice.
const FONT_DIR = path.join(__dirname, '..', '..', '..', 'assets', 'fonts');
const FONTS = {
  body: path.join(FONT_DIR, 'Manrope-Regular.ttf'),
  bold: path.join(FONT_DIR, 'Manrope-Bold.ttf'),
};
const hasFonts = (): boolean => fs.existsSync(FONTS.body) && fs.existsSync(FONTS.bold);


const LOGO = path.join(__dirname, '..', '..', '..', 'assets', 'logo.png');

/** +91 98765 43210 from 919876543210. */
const phoneText = (n: string): string => {
  const d = n.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : n;
};

/**
 * The invoice as a PDF (A4): boxed tax-invoice layout with the logo, a QR
 * code of the invoice link and a line-wise tax table. Manrope with the ₹
 * sign (Helvetica and "Rs." if the font files are missing).
 */
export const invoicePdf = async (d: InvoiceData): Promise<Buffer> => {
  const qr = d.link ? await QRCode.toBuffer(d.link, { margin: 0, width: 240, errorCorrectionLevel: 'M' }) : null;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30, size: 'A4', info: { Title: `${d.gstReady ? 'Tax Invoice' : 'Receipt'} ${d.number}` } });
    const own = hasFonts();
    if (own) {
      doc.registerFont('Body', FONTS.body);
      doc.registerFont('Bold', FONTS.bold);
    }
    const BODY = own ? 'Body' : 'Helvetica';
    const BOLD = own ? 'Bold' : 'Helvetica-Bold';
    const CUR = own ? '₹' : 'Rs.';
    const num = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const INK = '#111827';
    const MUTED = '#4B5563';
    const LINE = '#1F2937';
    const FILL = '#F3F4F6';
    const L = 30;
    const R = 565;
    const W = R - L;
    const SIDE = 185; // width of the right-hand column of the boxes
    const MID = R - SIDE;
    const PAD = 6;

    const box = (x: number, y: number, w: number, h: number, fill?: string) => {
      if (fill) doc.rect(x, y, w, h).fill(fill);
      doc.rect(x, y, w, h).lineWidth(0.7).strokeColor(LINE).stroke();
    };
    const text = (s: string, x: number, y: number, w: number, o: { bold?: boolean; size?: number; color?: string; align?: 'left' | 'right' | 'center' } = {}) => {
      doc.font(o.bold ? BOLD : BODY).fontSize(o.size ?? 8.5).fillColor(o.color ?? INK);
      doc.text(s, x, y, { width: w, align: o.align ?? 'left', lineGap: 1 });
      return doc.y;
    };
    const heightOf = (s: string, w: number, bold = false, size = 8.5) => {
      doc.font(bold ? BOLD : BODY).fontSize(size);
      return doc.heightOfString(s, { width: w, lineGap: 1 });
    };
    // "Label   : value" rows; returns the y after the last row.
    const pairs = (rows: Array<[string, string]>, x: number, y: number, w: number, labelW: number) => {
      for (const [k, v] of rows) {
        if (!v) continue;
        const h = Math.max(heightOf(k, labelW, true), heightOf(`: ${v}`, w - labelW));
        text(k, x, y, labelW, { bold: true });
        text(`: ${v}`, x + labelW, y, w - labelW);
        y += h + 2;
      }
      return y;
    };

    // ── 1. Header ──
    let y = 30;
    const headH = 52;
    box(L, y, MID - L, headH);
    box(MID, y, SIDE, headH);
    if (fs.existsSync(LOGO)) doc.image(LOGO, L + PAD + 2, y + 9, { width: 34, height: 34 });
    text('CleanCruisers', L + 50, y + 11, 300, { bold: true, size: 19 });
    text('Doorstep car wash & detailing · Delhi NCR', L + 51, y + 34, 300, { size: 8, color: MUTED });
    if (d.gstReady) text('Tax Invoice', MID, y + 17, SIDE, { bold: true, size: 17, align: 'center' });
    else {
      text('Receipt', MID, y + 10, SIDE, { bold: true, size: 17, align: 'center' });
      text('GST details not set up yet', MID, y + 33, SIDE, { size: 7.5, color: MUTED, align: 'center' });
    }
    y += headH;

    // ── 2. Seller | QR code and invoice number ──
    const sellerRows: Array<[string, string]> = [
      ['GSTIN', d.seller.gstin],
      ['State', `${d.seller.stateName} (${d.seller.stateCode})`],
      ['SAC', d.sac],
    ];
    const sx = L + PAD;
    const sw = MID - L - 2 * PAD;
    let ly = y + PAD;
    ly = text('Sold By / Service Provider', sx, ly, sw, { bold: true }) + 1;
    ly = text(d.seller.name.toUpperCase(), sx, ly, sw, { bold: true, size: 9.5 }) + 1;
    if (d.seller.address) ly = text(d.seller.address, sx, ly, sw) + 4;
    else ly += 3;
    ly = pairs(sellerRows, sx, ly, sw, 70);
    const qrSize = 78;
    const sellerH = Math.max(ly - y + PAD, qrSize + 40);
    box(L, y, MID - L, sellerH);
    box(MID, y, SIDE, sellerH);
    if (qr) doc.image(qr, MID + (SIDE - qrSize) / 2, y + PAD + 2, { width: qrSize, height: qrSize });
    text(`Invoice Number: ${d.number}`, MID + PAD, y + sellerH - 26, SIDE - 2 * PAD, { bold: true, align: 'center' });
    y += sellerH;

    // ── 3. Customer | booking ──
    const bx = L + PAD;
    const bw = MID - L - 2 * PAD;
    let by = text('Invoice To', bx, y + PAD, bw, { bold: true, size: 9 }) + 2;
    by = pairs(
      [
        ['Name', d.buyer.name],
        ['Phone', phoneText(d.buyer.phone)],
        ['Address', d.buyer.address],
        ['Pin code', d.pincode],
        ['State', `${d.buyer.stateName} (${d.buyer.stateCode})`],
      ],
      bx,
      by,
      bw,
      70
    );
    const rx = MID + PAD;
    const rw = SIDE - 2 * PAD;
    const ry = pairs(
      [
        ['Booking ID', d.bookingRef],
        ['Invoice Date', d.date],
        ['Service Date', d.serviceDate],
        ['Car', d.car],
        ['Place of Supply', d.placeOfSupply],
        ['Payment', d.payment],
      ],
      rx,
      y + PAD,
      rw,
      70
    );
    const custH = Math.max(by, ry) - y + PAD;
    box(L, y, MID - L, custH);
    box(MID, y, SIDE, custH);
    y += custH;

    // ── 4. Item table ──
    const igst = d.tax.length === 1;
    const cols: Array<{ title: string; w: number; align?: 'left' | 'right' | 'center' }> = igst
      ? [
          { title: 'Sr. no', w: 24, align: 'center' },
          { title: 'Service Description', w: 140 },
          { title: 'SAC', w: 44, align: 'center' },
          { title: 'Qty', w: 28, align: 'center' },
          { title: `Rate (${CUR})`, w: 52, align: 'right' },
          { title: `Discount (${CUR})`, w: 52, align: 'right' },
          { title: `Taxable Value (${CUR})`, w: 58, align: 'right' },
          { title: 'IGST (%)', w: 34, align: 'right' },
          { title: `IGST (${CUR})`, w: 46, align: 'right' },
          { title: `Total (${CUR})`, w: 57, align: 'right' },
        ]
      : [
          { title: 'Sr. no', w: 22, align: 'center' },
          { title: 'Service Description', w: 122 },
          { title: 'SAC', w: 38, align: 'center' },
          { title: 'Qty', w: 24, align: 'center' },
          { title: `Rate (${CUR})`, w: 46, align: 'right' },
          { title: `Discount (${CUR})`, w: 46, align: 'right' },
          { title: `Taxable Value (${CUR})`, w: 52, align: 'right' },
          { title: 'CGST (%)', w: 30, align: 'right' },
          { title: `CGST (${CUR})`, w: 41, align: 'right' },
          { title: 'SGST (%)', w: 30, align: 'right' },
          { title: `SGST (${CUR})`, w: 41, align: 'right' },
          { title: `Total (${CUR})`, w: 43, align: 'right' },
        ];
    const xs: number[] = [];
    cols.reduce((x, c) => (xs.push(x), x + c.w), L);
    const CELL = 4;
    const SIZE = 7.8;
    const tableRow = (cells: string[], o: { bold?: boolean; fill?: string; minH?: number } = {}) => {
      const h = Math.max(
        o.minH ?? 0,
        ...cells.map((c, k) => heightOf(c, cols[k].w - 2 * CELL, o.bold, SIZE) + 2 * CELL)
      );
      if (y + h > 800) {
        doc.addPage();
        y = 30;
      }
      box(L, y, W, h, o.fill);
      cells.forEach((c, k) => {
        if (k > 0) doc.moveTo(xs[k], y).lineTo(xs[k], y + h).lineWidth(0.7).strokeColor(LINE).stroke();
        text(c, xs[k] + CELL, y + CELL, cols[k].w - 2 * CELL, { bold: o.bold, size: SIZE, align: cols[k].align });
      });
      y += h;
    };
    tableRow(cols.map((c) => c.title), { bold: true, fill: FILL });
    const half = d.rate / 2;
    d.rows.forEach((r, k) => {
      const taxCells = igst
        ? [num(d.rate), num(r.tax[0])]
        : [num(half), num(r.tax[0]), num(half), num(r.tax[1])];
      tableRow(
        [
          String(k + 1),
          r.text,
          d.sac || '-',
          String(r.qty),
          num(r.rate),
          r.discount ? num(r.discount) : '-',
          num(r.taxable),
          ...taxCells,
          num(r.total),
        ],
        { minH: 22 }
      );
    });
    const sum = (f: (r: InvoiceRow) => number) => d.rows.reduce((s, r) => s + f(r), 0);
    const discountSum = sum((r) => r.discount);
    tableRow(
      [
        '',
        'Total',
        '',
        String(sum((r) => r.qty)),
        '',
        discountSum ? num(discountSum) : '-',
        num(d.taxable),
        ...(igst ? ['', num(d.tax[0].amount)] : ['', num(d.tax[0].amount), '', num(d.tax[1].amount)]),
        num(d.total),
      ],
      { bold: true, fill: FILL }
    );

    // ── 5. Amount in words ──
    const words = `Amount in Words: ${d.inWords}`;
    const wordsH = heightOf(words, W - 2 * PAD, true, 9) + 2 * PAD;
    box(L, y, W, wordsH);
    text('Amount in Words: ', L + PAD, y + PAD, W, { bold: true, size: 9 });
    text(d.inWords, L + PAD + doc.font(BOLD).fontSize(9).widthOfString('Amount in Words: '), y + PAD, W - 120, { size: 9 });
    y += wordsH;

    // ── 6. Footer: seller and support | signature note ──
    let fy = text(d.seller.name, L + PAD, y + PAD, MID - L - 2 * PAD, { bold: true, size: 9 }) + 2;
    fy = pairs(
      [
        ['GSTIN', d.seller.gstin],
        ['WhatsApp', d.supportWhatsApp ? phoneText(d.supportWhatsApp) : ''],
        ['Email', SUPPORT_EMAIL],
        ['Website', 'cleancruisers.in'],
      ],
      L + PAD,
      fy,
      MID - L - 2 * PAD,
      70
    );
    const footH = Math.max(fy - y + PAD, 62);
    box(L, y, MID - L, footH);
    box(MID, y, SIDE, footH);
    text('Computer-generated invoice.', MID + PAD, y + footH / 2 - 14, SIDE - 2 * PAD, { bold: true, align: 'center' });
    text('No signature required.', MID + PAD, y + footH / 2 + 1, SIDE - 2 * PAD, { color: MUTED, align: 'center' });
    y += footH;
    box(L, y, W, 20);
    text('Whether the tax is payable on reverse charge - No', L + PAD, y + 6, W, { bold: true });
    y += 20;

    // ── 7. Terms ──
    y += 14;
    if (y > 700) {
      doc.addPage();
      y = 30;
    }
    text('Terms & Conditions:', L, y, W, { bold: true, size: 9 });
    y = doc.y + 3;
    const contact = [
      d.supportWhatsApp ? `WhatsApp us at ${phoneText(d.supportWhatsApp)}` : '',
      `email ${SUPPORT_EMAIL}`,
    ]
      .filter(Boolean)
      .join(' or ');
    const terms = [
      `For any question about this service, ${contact} with your booking ID ${d.bookingRef}.`,
      `The service was carried out at the customer's address on ${d.serviceDate}. Prices include GST; discounts shown have been taken off the taxable value.`,
      'We never ask for your OTP, UPI PIN, CVV or bank details. Please do not share them with anyone.',
      d.link ? `Scan the QR code or open ${d.link} to view or download this invoice again.` : '',
      d.gstReady ? '' : 'This receipt will be issued as a tax invoice once the business GST details are added.',
    ].filter(Boolean);
    terms.forEach((t, k) => {
      text(`${k + 1}.`, L, y, 14, { size: 8, color: MUTED });
      y = text(t, L + 14, y, W - 14, { size: 8, color: MUTED }) + 2;
    });
    doc.end();
  });
};
