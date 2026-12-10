// Scheduled customer messages and the admin's WhatsApp alert.

import Settings from '../../models/Settings';
import { PlanSubscription } from '../models/customer';
import { addDays, dayLabel, todayKey } from '../time';
import { queueMessage } from '../services/common';
import { planView } from '../services/bookings';
import { AdminAlert } from '../notify';

/** Plan ending in 3 days (contract section 10): one reminder per end date. */
export const queuePlanEndingReminders = async (): Promise<number> => {
  const endsOn = addDays(todayKey(), 3);
  const subs = await PlanSubscription.find({ paid: true, cancelled: false, endsOn, endingRemindedOn: { $ne: endsOn } });
  let n = 0;
  for (const sub of subs) {
    const v = await planView(sub);
    if (v.status !== 'active') continue;
    const claimed = await PlanSubscription.updateOne({ _id: sub._id, endingRemindedOn: { $ne: endsOn } }, { $set: { endingRemindedOn: endsOn } });
    if (claimed.modifiedCount !== 1) continue;
    const left = Math.max(0, v.visitsTotal - v.visitsUsed - v.visitsBooked);
    await queueMessage(sub.phone, 'plan_ending', [v.name, dayLabel(endsOn), left]);
    n++;
  }
  return n;
};

/**
 * WhatsApp to the admin alert phone (ShineStaff Company Settings) for new
 * app bookings and customer requests (parity spec G1).
 */
export const queueAdminWhatsApp = async (a: AdminAlert): Promise<void> => {
  const s = await Settings.findOne({ settingsId: 'global' }).select('adminAlertPhone').lean();
  const digits = (s?.adminAlertPhone ?? '').replace(/\D/g, '');
  const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(phone)) return;
  await queueMessage(phone, 'admin_alert', [a.message]);
};
