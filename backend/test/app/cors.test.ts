// CORS_ORIGINS: which websites may call the server from a browser.
import { originAllowed } from '../../src/config/cors';

const withEnv = (vars: Record<string, string | undefined>, fn: () => void) => {
  const old = { CORS_ORIGINS: process.env.CORS_ORIGINS, NODE_ENV: process.env.NODE_ENV };
  Object.assign(process.env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

describe('CORS_ORIGINS', () => {
  it('unset: every site, as before', () => {
    withEnv({ CORS_ORIGINS: undefined }, () => expect(originAllowed('https://evil.example')).toBe(true));
  });

  it('set: only the listed sites; the mobile app (no Origin) always', () => {
    withEnv({ CORS_ORIGINS: 'https://shinestaff.vercel.app/, https://admin.cleancruisers.in', NODE_ENV: 'production' }, () => {
      expect(originAllowed('https://shinestaff.vercel.app')).toBe(true);
      expect(originAllowed('https://admin.cleancruisers.in')).toBe(true);
      expect(originAllowed('https://evil.example')).toBe(false);
      expect(originAllowed('http://localhost:3000')).toBe(false);
      expect(originAllowed(undefined)).toBe(true);
    });
  });

  it('localhost works while not in production', () => {
    withEnv({ CORS_ORIGINS: 'https://shinestaff.vercel.app', NODE_ENV: 'test' }, () => {
      expect(originAllowed('http://localhost:3000')).toBe(true);
    });
  });
});
