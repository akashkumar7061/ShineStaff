// Reminds the admins about Inbox items nobody has handled: if a new booking
// or a customer request waits 15 minutes, the alert (sound in the open
// panel, phone notification, WhatsApp to the admin phone) goes out again,
// every 15 minutes, at most 4 times. Only in working hours, so a booking made
// at night doesn't ring the admin's phone all night; it reminds them in the
// morning instead.
//
// An invoice the customer hasn't got is different: there is no alert when the
// service ends, so the first one goes out 5 minutes later (then every 15
// minutes, as above), and until an hour after closing, since the last jobs
// end at closing time.
//
// The server runs this every minute (src/index.ts). What was last reminded is
// kept on the job, so a restart doesn't send everything again.

import Job from '../models/Job';
import { alertAdmins } from './notify';
import { inbox, InboxKind } from './services/admin';
import { settings } from './services/bookings';
import { ist } from './services/common';
import { now } from './time';

export const REMIND_EVERY_MINUTES = 15;
export const MAX_REMINDERS = 4;
/** Minutes after the service before the first "invoice not sent" alert. */
export const INVOICE_FIRST_ALERT_MINUTES = 5;
/** Invoice alerts keep going this long after closing time. */
const INVOICE_AFTER_CLOSE_MINUTES = 60;

const WHAT: Record<InboxKind, string> = {
  newRequest: 'new booking',
  customerRequest: 'customer request',
  reassign: 'needs a new worker',
  needsNewTime: 'needs a new time',
  carSizeWaiting: 'car size: no answer',
  invoiceNotSent: 'invoice not sent to the customer',
};

interface Reminder {
  /** Which waiting item this is about; a new one starts the count again. */
  key: string;
  at: Date;
  count: number;
}

/** Sends the reminders that are due; returns how many. */
export const remindWaitingItems = async (): Promise<number> => {
  const t = now();
  const s = await settings();
  const { minute } = ist(t);
  const inHours = minute >= s.open && minute < s.close;
  const invoiceHours = minute >= s.open && minute < s.close + INVOICE_AFTER_CLOSE_MINUTES;
  if (!inHours && !invoiceHours) return 0;
  let sent = 0;
  for (const { kind, booking: b } of await inbox()) {
    const invoice = kind === 'invoiceNotSent';
    if (!(invoice ? invoiceHours : inHours)) continue;
    const key = `${kind}:${b.openRequest?.at ?? b.offer?.expiresAt ?? ''}`;
    const j = await Job.findOne({ source: 'app', 'app.ref': b.ref }).select('app.adminReminder').lean();
    const last = (j?.app as { adminReminder?: Reminder | null } | undefined)?.adminReminder ?? null;
    if (invoice && (!last || last.key !== key)) {
      // No alert went out when the service ended: the first one is now, 5 minutes on.
      if (b.waitingMinutes < INVOICE_FIRST_ALERT_MINUTES) continue;
      alertAdmins({
        type: 'APP_REMINDER',
        ref: b.ref,
        message: `Invoice not sent yet for ${b.ref}: send it to the customer from the App Inbox`,
      });
      await Job.updateOne({ source: 'app', 'app.ref': b.ref }, { $set: { 'app.adminReminder': { key, at: t, count: 1 } } });
      sent++;
      continue;
    }
    if (!last || last.key !== key) {
      // First time we see it waiting: the first alert went out when it came in.
      await Job.updateOne({ source: 'app', 'app.ref': b.ref }, { $set: { 'app.adminReminder': { key, at: t, count: 0 } } });
      continue;
    }
    if (last.count >= MAX_REMINDERS) continue;
    if (t.getTime() - new Date(last.at).getTime() < REMIND_EVERY_MINUTES * 60_000) continue;
    const mins = b.waitingMinutes;
    alertAdmins({
      type: 'APP_REMINDER',
      ref: b.ref,
      message: `Still waiting ${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}: ${WHAT[kind]} ${b.ref}`,
    });
    await Job.updateOne(
      { source: 'app', 'app.ref': b.ref },
      { $set: { 'app.adminReminder': { key, at: t, count: last.count + 1 } } }
    );
    sent++;
  }
  return sent;
};
