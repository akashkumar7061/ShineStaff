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

/** Public link to the invoice PDF (no login; the signature makes it unguessable). */
export const invoiceUrl = (ref: string): string =>
  `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/api/app/v1/invoices/${ref}.pdf?sig=${invoiceSig(ref)}`;

// ── States ────────────────────────────────────────────────────────────────────

const STATES: Record<string, string> = {
  '06': 'Haryana',
  '07': 'Delhi',
  '09': 'Uttar Pradesh',
  '08': 'Rajasthan',
  '03': 'Punjab',
  '04': 'Chandigarh',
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
  const sellerState = gstReady ? gstin.slice(0, 2) : '07';
  const buyerState = stateOfPincode(a.address?.pincode) ?? sellerState;
  const split = taxSplit(bill.total, s.gstRate, buyerState === sellerState);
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
      stateCode: sellerState,
      stateName: stateName(sellerState),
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

const money = (n: number) => `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The invoice as a PDF (A4). The built-in font has no ₹ sign, so it says Rs. */
export const invoicePdf = (d: InvoiceData): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4', info: { Title: `${d.title} ${d.number}` } });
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
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#0F172A');
      doc.text(label, left, y, { width: 360 });
      doc.text(value, 410, y, { width: right - 410, align: 'right' });
      doc.moveDown(0.3);
    };

    doc.font('Helvetica-Bold').fontSize(18).fillColor('#0F172A').text(d.seller.name);
    doc.font('Helvetica').fontSize(9).fillColor('#475569');
    if (d.seller.address) doc.text(d.seller.address);
    if (d.seller.gstin) doc.text(`GSTIN: ${d.seller.gstin}  ·  State: ${d.seller.stateName} (${d.seller.stateCode})`);
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(14).fillColor(d.gstReady ? '#15803D' : '#B45309').text(d.title.toUpperCase());
    doc.font('Helvetica').fontSize(10).fillColor('#0F172A');
    doc.text(`Invoice no: ${d.number}    Date: ${d.date}    Booking: ${d.bookingRef}`);
    line();

    doc.font('Helvetica-Bold').fontSize(10).text('Bill to');
    doc.font('Helvetica').fontSize(10).text(`${d.buyer.name}  ·  ${d.buyer.phone}`);
    if (d.buyer.address) doc.text(d.buyer.address);
    doc.text(`Place of supply: ${d.placeOfSupply}`);
    doc.text(`Service: car cleaning at the customer's address on ${d.serviceDate} (${d.car})${d.sac ? `  ·  SAC ${d.sac}` : ''}`);
    line();

    doc.font('Helvetica-Bold').fontSize(10);
    row('Description', 'Amount (incl. GST)', true);
    for (const l of d.lines) row(l.text, money(l.amount));
    for (const x of d.discounts) row(`Less: ${x.text}`, `- ${money(x.amount)}`);
    if (d.lateFee > 0) row('Late cancellation fee (earlier booking)', money(d.lateFee));
    line();
    row('Total', money(d.total), true);
    row('Taxable value', money(d.taxable));
    for (const t of d.tax) row(`${t.name} @ ${t.rate}%`, money(t.amount));
    doc.moveDown(0.3);
    doc.font('Helvetica-Oblique').fontSize(9).fillColor('#475569').text(`Amount in words: ${d.inWords}`, left);
    doc.text(d.payment, left);
    line();
    doc.font('Helvetica').fontSize(8).fillColor('#64748B');
    if (!d.gstReady) {
      doc.text('This receipt will be issued as a tax invoice once the business GST details are added in ShineStaff.', left);
    }
    doc.text('This is a computer-generated invoice and needs no signature.', left);
    doc.end();
  });
