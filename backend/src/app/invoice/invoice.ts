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

// ── What the invoice says ─────────────────────────────────────────────────────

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
  return {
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


/** The invoice as a PDF (A4), in Manrope with the ₹ sign (Helvetica and "Rs." if the font files are missing). */
export const invoicePdf = (d: InvoiceData): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4', info: { Title: `${d.title} ${d.number}` } });
    const own = hasFonts();
    if (own) {
      doc.registerFont('Body', FONTS.body);
      doc.registerFont('Bold', FONTS.bold);
    }
    const BODY = own ? 'Body' : 'Helvetica';
    const BOLD = own ? 'Bold' : 'Helvetica-Bold';
    const ITALIC = own ? 'Body' : 'Helvetica-Oblique';
    const money = (n: number) =>
      `${own ? '₹' : 'Rs.'} ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 50;
    const right = 545;
    const line = () => {
      doc.moveDown(0.5).strokeColor('#E2E8F0').lineWidth(1).moveTo(left, doc.y).lineTo(right, doc.y).stroke().moveDown(0.5);
    };
    const row = (label: string, value: string, bold = false) => {
      const y = doc.y;
      doc.font(bold ? BOLD : BODY).fontSize(10).fillColor('#0F172A');
      doc.text(label, left, y, { width: 360 });
      doc.text(value, 410, y, { width: right - 410, align: 'right' });
      doc.moveDown(0.3);
    };

    doc.font(BOLD).fontSize(18).fillColor('#0F172A').text(d.seller.name);
    doc.font(BODY).fontSize(9).fillColor('#475569');
    if (d.seller.address) doc.text(d.seller.address);
    if (d.seller.gstin) doc.text(`GSTIN: ${d.seller.gstin}  ·  State: ${d.seller.stateName} (${d.seller.stateCode})`);
    doc.moveDown(0.8);
    doc.font(BOLD).fontSize(14).fillColor(d.gstReady ? '#15803D' : '#B45309').text(d.title.toUpperCase());
    doc.font(BODY).fontSize(10).fillColor('#0F172A');
    doc.text(`Invoice no: ${d.number}    Date: ${d.date}    Booking: ${d.bookingRef}`);
    line();

    doc.font(BOLD).fontSize(10).text('Bill to');
    doc.font(BODY).fontSize(10).text(`${d.buyer.name}  ·  ${d.buyer.phone}`);
    if (d.buyer.address) doc.text(d.buyer.address);
    doc.text(`Place of supply: ${d.placeOfSupply}`);
    doc.text(`Service: car cleaning at the customer's address on ${d.serviceDate} (${d.car})${d.sac ? `  ·  SAC ${d.sac}` : ''}`);
    line();

    doc.font(BOLD).fontSize(10);
    row('Description', 'Amount (incl. GST)', true);
    for (const l of d.lines) row(l.text, money(l.amount));
    for (const x of d.discounts) row(`Less: ${x.text}`, `- ${money(x.amount)}`);
    if (d.lateFee > 0) row('Late cancellation fee (earlier booking)', money(d.lateFee));
    line();
    row('Total', money(d.total), true);
    row('Taxable value', money(d.taxable));
    for (const t of d.tax) row(`${t.name} @ ${t.rate}%`, money(t.amount));
    doc.moveDown(0.3);
    doc.font(ITALIC).fontSize(9).fillColor('#475569').text(`Amount in words: ${d.inWords}`, left);
    doc.text(d.payment, left);
    line();
    doc.font(BODY).fontSize(8).fillColor('#64748B');
    if (!d.gstReady) {
      doc.text('This receipt will be issued as a tax invoice once the business GST details are added in ShineStaff.', left);
    }
    doc.text('This is a computer-generated invoice and needs no signature.', left);
    doc.end();
  });
