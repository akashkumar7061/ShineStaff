// While WhatsApp sending is in test mode (no Meta setup yet), the customer's
// messages are only logged. So that the customer still hears about a
// decision, the admin panel opens WhatsApp with the message already typed
// and the admin taps Send. Once sending is switched on, the server sends
// the message itself and this returns nothing, so nobody gets it twice.

import Job from '../../models/Job';
import WhatsAppSetting from '../../models/WhatsAppSetting';
import { AppMessage } from '../models/customer';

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
  const job = await Job.findOne({ source: 'app', 'app.ref': ref }).select('_id app.phone').lean();
  const phone = job?.app?.phone;
  if (!job || !phone) return null;
  const m = await AppMessage.findOne({ jobId: job._id, phone, createdAt: { $gte: since } })
    .sort({ _id: -1 })
    .select('phone text')
    .lean();
  return m ? { phone: `91${m.phone}`, text: m.text } : null;
};
