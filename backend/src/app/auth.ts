// Customer login for the app API: `Authorization: Bearer <Firebase ID token>`.
// The phone number comes from the verified token, never from the request.
//
// Test mode: a token 'dev:9876543210' logs in as that phone, so the app's
// test build and the tests can run without Firebase. It needs BOTH
// APP_AUTH_DEV=true AND a server that says it isn't live: APP_ENV=staging,
// or NODE_ENV=development/test. Render doesn't set NODE_ENV, so a live server
// that got APP_AUTH_DEV by mistake still refuses dev tokens.
//
// Firebase setup: FIREBASE_SERVICE_ACCOUNT holds the service-account JSON
// (or GOOGLE_APPLICATION_CREDENTIALS points to the file).

import { NextFunction, Request, Response } from 'express';
import { ApiCode, ApiError } from './errors';

export interface AppRequest extends Request {
  phone?: string;
  firebaseUid?: string;
}

export const PHONE_RE = /^[6-9]\d{9}$/;

export const devAuthEnabled = (): boolean =>
  process.env.APP_AUTH_DEV === 'true' &&
  process.env.NODE_ENV !== 'production' &&
  (process.env.APP_ENV === 'staging' || process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test');

type Verify = (token: string) => Promise<{ uid: string; phone_number?: string }>;
let verifier: Verify | null = null;

const firebaseVerifier = async (): Promise<Verify> => {
  if (verifier) return verifier;
  const admin = (await import('firebase-admin')).default;
  if (admin.apps.length === 0) {
    const json = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (json) {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(json)) });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp({ credential: admin.credential.applicationDefault() });
    } else {
      throw new Error('Firebase is not set up (FIREBASE_SERVICE_ACCOUNT)');
    }
  }
  verifier = (token) => admin.auth().verifyIdToken(token, true);
  return verifier;
};

/** Deletes the customer's Firebase login (account deletion). Nothing to do
 *  without Firebase (dev logins). */
export const deleteFirebaseUser = async (uid: string): Promise<void> => {
  await firebaseVerifier();
  const admin = (await import('firebase-admin')).default;
  try {
    await admin.auth().deleteUser(uid);
  } catch (e) {
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e;
  }
};

/** Warns at start-up when the app API can't log customers in. */
export const checkAppAuth = (): void => {
  if (process.env.APP_AUTH_DEV === 'true' && !devAuthEnabled()) {
    console.warn('[app api] APP_AUTH_DEV is ignored: set APP_ENV=staging on a staging server (never on the live one).');
  } else if (devAuthEnabled()) {
    console.warn('[app api] Dev logins are ON (any phone, no OTP). This must never be the live server.');
  }
  if (!process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.GOOGLE_APPLICATION_CREDENTIALS && !devAuthEnabled()) {
    console.warn('[app api] FIREBASE_SERVICE_ACCOUNT is not set: customer app logins will fail.');
  }
};

const authFailed = () => new ApiError(ApiCode.authRequired, 'Please log in again.');

export const requireCustomer = async (req: AppRequest, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw authFailed();

    if (token.startsWith('dev:')) {
      const phone = token.slice(4);
      if (!devAuthEnabled() || !PHONE_RE.test(phone)) throw authFailed();
      req.phone = phone;
      return next();
    }

    let verify: Verify;
    try {
      verify = await firebaseVerifier();
    } catch (e) {
      console.error('[app api] login check unavailable:', (e as Error).message);
      throw new ApiError(ApiCode.unavailable, 'Login is not available right now. Please try again later.');
    }
    let decoded: { uid: string; phone_number?: string };
    try {
      decoded = await verify(token);
    } catch {
      throw authFailed();
    }
    const m = /^\+91([6-9]\d{9})$/.exec(decoded.phone_number ?? '');
    if (!m) throw authFailed();
    req.phone = m[1];
    req.firebaseUid = decoded.uid;
    next();
  } catch (e) {
    next(e);
  }
};

/** Tests only: replace the Firebase check. */
export const setVerifierForTests = (v: Verify | null): void => {
  if (process.env.NODE_ENV === 'production') throw new Error('Tests only');
  verifier = v;
};
