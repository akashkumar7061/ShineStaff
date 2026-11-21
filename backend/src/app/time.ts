// India time for the customer app. Every date and time in the contract is IST
// (no daylight saving, always +05:30), whatever time zone the server runs in.
// Dates are 'YYYY-MM-DD' keys, times are minutes after midnight.

const IST_MS = 330 * 60_000;

let clock: () => Date = () => new Date();

/** The current time. Tests replace the clock with [setClockForTests]. */
export const now = (): Date => clock();

export const setClockForTests = (fn: (() => Date) | null): void => {
  if (process.env.NODE_ENV === 'production') throw new Error('The clock can only be changed in tests');
  clock = fn ?? (() => new Date());
};

const two = (n: number) => String(n).padStart(2, '0');

/** IST calendar parts of an instant. */
export const ist = (d: Date): { key: string; minute: number; weekday: number } => {
  const x = new Date(d.getTime() + IST_MS);
  return {
    key: `${x.getUTCFullYear()}-${two(x.getUTCMonth() + 1)}-${two(x.getUTCDate())}`,
    minute: x.getUTCHours() * 60 + x.getUTCMinutes(),
    weekday: x.getUTCDay(), // 0 = Sunday
  };
};

export const todayKey = (): string => ist(now()).key;
export const nowMinute = (): number => ist(now()).minute;

const parts = (key: string): [number, number, number] => {
  const [y, m, d] = key.split('-').map(Number);
  return [y, m, d];
};

export const isDateKey = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = parts(s);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};

/** The instant of [minute] on IST day [key]. */
export const istDate = (key: string, minute = 0): Date => {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d, 0, minute) - IST_MS);
};

export const addDays = (key: string, n: number): string => {
  const [y, m, d] = parts(key);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${two(x.getUTCMonth() + 1)}-${two(x.getUTCDate())}`;
};

export const weekdayOf = (key: string): number => {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** ISO 8601 in IST with offset, e.g. 2026-11-21T09:30:00+05:30. */
export const isoIst = (d: Date | null | undefined): string | null => {
  if (!d) return null;
  const x = new Date(d.getTime() + IST_MS);
  return (
    `${x.getUTCFullYear()}-${two(x.getUTCMonth() + 1)}-${two(x.getUTCDate())}` +
    `T${two(x.getUTCHours())}:${two(x.getUTCMinutes())}:${two(x.getUTCSeconds())}+05:30`
  );
};

/** '2026-11-22' → 'Sun, 22 Nov' (customer messages). */
export const dayLabel = (key: string): string => {
  const [y, m, d] = key.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[x.getUTCDay()]}, ${d} ${months[m - 1]}`;
};

/** 570 → '09:30'. */
export const hhmm = (minute: number): string => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;

/** '09:30' → 570, or null. */
export const parseHhmm = (s: unknown): number | null => {
  if (typeof s !== 'string') return null;
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  return h < 24 && mm < 60 ? h * 60 + mm : null;
};

/** 570 → '9:30 AM' (the app's clockLabel). */
export const clockLabel = (minute: number): string => {
  const h = Math.floor(minute / 60);
  const shown = h % 12 === 0 ? 12 : h % 12;
  return `${shown}:${two(minute % 60)} ${h < 12 ? 'AM' : 'PM'}`;
};

/** '9:30 – 11:30 AM' (the app's timeRangeLabel). */
export const timeRangeLabel = (start: number, end: number): string => {
  const hm = (m: number) => {
    const h = Math.floor(m / 60) % 12 === 0 ? 12 : Math.floor(m / 60) % 12;
    return m % 60 === 0 ? `${h}` : `${h}:${two(m % 60)}`;
  };
  const ap = (m: number) => (m < 12 * 60 ? 'AM' : 'PM');
  return ap(start) === ap(end)
    ? `${hm(start)} – ${hm(end)} ${ap(end)}`
    : `${hm(start)} ${ap(start)} – ${hm(end)} ${ap(end)}`;
};

/** ShineStaff's own slot text, '09:30 AM - 11:30 AM', so admin screens read app jobs. */
export const staffSlot = (start: number, end: number): string => {
  const f = (m: number) => {
    const h = Math.floor(m / 60);
    const shown = h % 12 === 0 ? 12 : h % 12;
    return `${two(shown)}:${two(m % 60)} ${h < 12 ? 'AM' : 'PM'}`;
  };
  return `${f(start)} - ${f(end)}`;
};

/** Parses ShineStaff's '08:00 AM - 02:00 PM' into minutes, or null. */
export const parseStaffSlot = (s: string | undefined | null): { start: number; end: number } | null => {
  if (!s) return null;
  const p = s.split('-');
  if (p.length < 2) return null;
  const t = (x: string) => {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(x.trim());
    if (!m) return null;
    let h = Number(m[1]);
    const ap = m[3].toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + Number(m[2]);
  };
  const start = t(p[0]);
  const end = t(p[1]);
  return start === null || end === null || end <= start ? null : { start, end };
};

/**
 * Adds working minutes (open–close) to [from]; time outside working hours
 * doesn't count (H1: a request at night is confirmed the next morning).
 */
export const addWorkingMinutes = (from: Date, minutes: number, open: number, close: number): Date => {
  let { key, minute } = ist(from);
  let left = minutes;
  for (;;) {
    if (minute < open) {
      minute = open;
      continue;
    }
    if (minute >= close) {
      key = addDays(key, 1);
      minute = open;
      continue;
    }
    const room = close - minute;
    if (left <= room) {
      // Keep seconds from `from` only when no jump happened.
      const same = ist(from);
      return same.key === key && same.minute === minute
        ? new Date(from.getTime() + left * 60_000)
        : istDate(key, minute + left);
    }
    left -= room;
    key = addDays(key, 1);
    minute = open;
  }
};
