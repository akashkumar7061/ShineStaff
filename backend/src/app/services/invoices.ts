// Builds the GST invoice PDF of a completed app booking.

import Job from '../../models/Job';
import { appSettings } from '../models/AppSettings';
import { AppCustomer } from '../models/customer';
import { invoiceData, invoicePdf } from '../invoice/invoice';

/** The PDF, or null when the booking has no invoice (not completed). */
export const invoicePdfFor = async (ref: string): Promise<{ number: string; pdf: Buffer } | null> => {
  const j = await Job.findOne({ source: 'app', 'app.ref': ref });
  if (!j?.app?.invoice) return null;
  const c = await AppCustomer.findOne({ phone: j.app.phone }).lean();
  const d = invoiceData(j, await appSettings(), j.app.recipient?.name && !c?.name ? j.app.recipient.name : c?.name ?? j.clientName);
  return { number: d.number, pdf: await invoicePdf(d) };
};
