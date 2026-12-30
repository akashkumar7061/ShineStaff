// Staff mobile numbers: stored as 10 digits; older records may carry +91 or 91.

import User from '../models/User';

/** The 10-digit Indian mobile number in `raw` (spaces, dashes, +91 or 91 allowed), or null. */
export const normalizePhone = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  let d = raw.replace(/[\s()-]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
};

/** The ways the same number may be stored. */
export const phoneVariants = (tenDigits: string): string[] => [tenDigits, `+91${tenDigits}`, `91${tenDigits}`];

export const MIN_PASSWORD_LENGTH = 6;

/**
 * The 10-digit number to save for a staff account, or an error message: the
 * number must be valid and not used by another account (`selfId`), because
 * login finds the account by its number.
 */
export const staffPhoneToSave = async (
  raw: unknown,
  selfId?: string
): Promise<{ phone: string } | { error: string; status: number }> => {
  const phone = normalizePhone(raw);
  if (!phone) return { error: 'Enter a valid 10-digit mobile number', status: 400 };
  const other = await User.findOne({ phone: { $in: phoneVariants(phone) }, ...(selfId ? { _id: { $ne: selfId } } : {}) }).select('name leftAt');
  if (other?.leftAt) return { error: `This mobile number belongs to ${other.name}, who left. In Worker Management, open "Left company" and bring them back, or change the number there.`, status: 409 };
  if (other) return { error: 'This mobile number is already used by another account', status: 409 };
  return { phone };
};
