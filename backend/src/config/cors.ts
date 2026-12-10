// Which websites may call this server from a browser (API and live updates).
//
// CORS_ORIGINS: comma-separated origins, e.g.
//   https://shinestaff.vercel.app,https://admin.cleancruisers.in
// When it is set, only those sites (plus localhost while not in production)
// get answers a browser will let them read. The mobile app sends no Origin
// and is not affected. When it is not set, every site is allowed, as before,
// and the server warns at start-up.

const clean = (s: string) => s.trim().replace(/\/+$/, '');

export const allowedOrigins = (): string[] =>
  (process.env.CORS_ORIGINS ?? '').split(',').map(clean).filter(Boolean);

export const originAllowed = (origin: string | undefined): boolean => {
  if (!origin) return true; // not a browser page (mobile app, server-to-server, curl)
  const list = allowedOrigins();
  if (list.length === 0) return true;
  if (list.includes(clean(origin))) return true;
  return process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
};

/** For the cors package and Socket.IO: allow or quietly refuse. */
export const corsOrigin = (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void): void =>
  callback(null, originAllowed(origin));

export const checkCors = (): void => {
  if (allowedOrigins().length === 0) {
    console.warn('[security] CORS_ORIGINS is not set: any website can call this server from a browser. Set it to the admin site.');
  }
};
