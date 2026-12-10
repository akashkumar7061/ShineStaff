// While WhatsApp sending is in test mode (no Meta setup yet), the customer's
// messages are only logged. So that the customer still hears about a
// decision, the admin panel opens WhatsApp with the message already typed
// and the admin taps Send. Once sending is switched on, the server sends
// the message itself and this returns nothing, so nobody gets it twice.

import Job from '../../models/Job';
import WhatsAppSetting from '../../models/WhatsAppSetting';
import { AppMessage } from '../models/customer';
import { invoiceUrl } from '../invoice/invoice';

export interface ManualWhatsApp {
  /** With the country code, as wa.me wants it: 91XXXXXXXXXX. */
  phone: string;
  text: string;
}

/**
 * The customer's message that an admin action queued after `since`, for the
 * admin to send by hand; null when the server sends WhatsApp itself or the
 * action queued nothing for the customer.
 */
export const manualWhatsApp = async (ref: string, since: Date): Promise<ManualWhatsApp | null> => {
  const s = await WhatsAppSetting.findOne({ settingId: 'global' }).select('useMockApi').lean();
  if (!(s?.useMockApi ?? true)) return null;
  const job = await Job.findOne({ source: 'app', 'app.ref': ref }).select('_id app.phone app.ref').lean();
  const phone = job?.app?.phone;
  if (!job || !phone) return null;
  const m = await AppMessage.findOne({ jobId: job._id, phone, createdAt: { $gte: since } })
    .sort({ _id: -1 })
    .select('phone text template')
    .lean();
  if (!m) return null;
  return { phone: `91${m.phone}`, text: handSentText(m, job.app?.ref) };
};

/** Emoji and the invisible marks that go with them (variation selector, joiner). */
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]+ ?/gu;

/**
 * The text to send by hand for a queued message. WhatsApp on a computer turns
 * emoji passed in a wa.me link into "�", so they are left out (the server's
 * own WhatsApp messages keep them). A hand-sent message can't carry the
 * invoice PDF, so the invoice goes as a link.
 */
export const handSentText = (m: { template: string; text: string }, ref: string | null | undefined): string => {
  const text = m.text.replace(EMOJI, '').replace(/^[ \t]+/gm, '');
  const linked = Boolean((process.env.INVOICE_LINK_BASE ?? '').trim() || (process.env.PUBLIC_BASE_URL ?? '').trim());
  return m.template === 'invoice' && linked && ref ? `${text}\n\nInvoice (PDF): ${invoiceUrl(ref)}` : text;
};
