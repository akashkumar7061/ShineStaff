// Delivers the queued customer-app WhatsApp messages (AppMessage) from the
// CleanCruisers number, through Meta's WhatsApp Cloud API with approved
// templates. Uses ShineStaff's existing WhatsApp settings: the CleanCruisers
// phone number ID and token (or the global ones), and the test-mode switch
// (useMockApi), in which messages are logged and marked as test sends.
//
// Runs every 30 seconds from the server. Failed sends retry up to 3 times
// (after 5 and 10 minutes); the admin can retry later from ShineStaff.

import WhatsAppSetting from '../../models/WhatsAppSetting';
import Job from '../../models/Job';
import { AppMessage, IAppMessage } from '../models/customer';
import { invoiceFileUrl } from '../invoice/invoice';
import { TemplateKey, TEMPLATES } from './templates';

export const MAX_ATTEMPTS = 3;

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  json: () => Promise<any>;
}>;

let fetcher: FetchLike = (url, init) => fetch(url, init) as never;

/** Tests only: replace the HTTP call to Meta. */
export const setFetchForTests = (f: FetchLike | null): void => {
  if (process.env.NODE_ENV === 'production') throw new Error('Tests only');
  fetcher = f ?? ((url, init) => fetch(url, init) as never);
};

interface Creds {
  mock: boolean;
  apiUrl: string;
  phoneNumberId: string;
  token: string;
}

const credentials = async (): Promise<Creds> => {
  const s = await WhatsAppSetting.findOne({ settingId: 'global' }).lean();
  return {
    mock: s?.useMockApi ?? true,
    apiUrl: s?.whatsappApiUrl || 'https://graph.facebook.com/v17.0',
    phoneNumberId: s?.cleanCruisersPhoneNumberId || s?.whatsappPhoneNumberId || '',
    token: s?.cleanCruisersAccessToken || s?.whatsappAccessToken || '',
  };
};

/** The Cloud API request body for a message. */
export const metaPayload = async (m: Pick<IAppMessage, 'phone' | 'template' | 'params' | 'jobId'>) => {
  const t = TEMPLATES[m.template as TemplateKey];
  if (!t) throw new Error(`Unknown template ${m.template}`);
  const components: unknown[] = [];
  if ('header' in t && t.header === 'document') {
    const job = m.jobId ? await Job.findById(m.jobId).select('app.ref app.invoice').lean() : null;
    if (!job?.app?.invoice) throw new Error('The invoice is not ready');
    components.push({
      type: 'header',
      parameters: [
        {
          type: 'document',
          document: { link: invoiceFileUrl(job.app.ref), filename: `CleanCruisers-invoice-${job.app.invoice.number.replace(/[^A-Za-z0-9-]/g, '-')}.pdf` },
        },
      ],
    });
  }
  components.push({ type: 'body', parameters: m.params.map((text) => ({ type: 'text', text })) });
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: `91${m.phone}`,
    type: 'template',
    template: { name: t.meta, language: { code: 'en' }, components },
  };
};

const sendOne = async (m: IAppMessage, c: Creds): Promise<void> => {
  const t = new Date();
  try {
    const payload = await metaPayload(m);
    if (c.mock) {
      console.log(`[app whatsapp: test mode] to ${m.phone} (${m.template}): ${m.text}`);
      await AppMessage.updateOne({ _id: m._id }, { $set: { status: 'sent', mock: true, sentAt: t, error: '' }, $inc: { attempts: 1 } });
      return;
    }
    if (!c.phoneNumberId || !c.token) throw new Error('WhatsApp is not set up: add the CleanCruisers phone number ID and token');
    if (!process.env.PUBLIC_BASE_URL && 'header' in TEMPLATES[m.template as TemplateKey]) {
      throw new Error('PUBLIC_BASE_URL is not set, so the invoice link would not open');
    }
    const res = await fetcher(`${c.apiUrl}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || 'WhatsApp did not accept the message');
    await AppMessage.updateOne(
      { _id: m._id },
      { $set: { status: 'sent', mock: false, sentAt: t, providerId: data?.messages?.[0]?.id ?? '', error: '' }, $inc: { attempts: 1 } }
    );
  } catch (e) {
    const attempts = m.attempts + 1;
    await AppMessage.updateOne(
      { _id: m._id },
      {
        $set: {
          status: 'failed',
          error: (e as Error).message.slice(0, 500),
          nextTryAt: attempts < MAX_ATTEMPTS ? new Date(t.getTime() + attempts * 5 * 60_000) : null,
        },
        $inc: { attempts: 1 },
      }
    );
  }
};

let running = false;

/** Sends what is due. Safe to call often; one run at a time per server. */
export const processMessageQueue = async (limit = 25): Promise<number> => {
  if (running) return 0;
  running = true;
  try {
    const t = new Date();
    // A message stuck in 'sending' (server stopped mid-send) goes back to the queue.
    await AppMessage.updateMany({ status: 'sending', updatedAt: { $lt: new Date(t.getTime() - 10 * 60_000) } }, { $set: { status: 'queued' } });
    const due = await AppMessage.find({
      $or: [{ status: 'queued' }, { status: 'failed', attempts: { $lt: MAX_ATTEMPTS }, nextTryAt: { $lte: t } }],
    })
      .sort({ _id: 1 })
      .limit(limit);
    if (due.length === 0) return 0;
    const c = await credentials();
    let n = 0;
    for (const m of due) {
      const claimed = await AppMessage.findOneAndUpdate({ _id: m._id, status: m.status }, { $set: { status: 'sending' } }, { new: true });
      if (!claimed) continue; // another server took it
      await sendOne(claimed, c);
      n++;
    }
    return n;
  } finally {
    running = false;
  }
};

/** Admin: send a failed message again now. */
export const retryMessage = async (id: string): Promise<void> => {
  await AppMessage.updateOne({ _id: id, status: 'failed' }, { $set: { status: 'queued', attempts: 0, nextTryAt: null } });
  await processMessageQueue();
};
