// Errors in the contract's shape (docs/API_CONTRACT.md section 1):
// { "error": { "code", "message", "details" } }. `message` is safe to show
// to the customer; the app acts on `code`.

import { NextFunction, Request, Response } from 'express';

export const ApiCode = {
  invalidInput: 'INVALID_INPUT',
  authRequired: 'AUTH_REQUIRED',
  notYours: 'NOT_YOURS',
  notFound: 'NOT_FOUND',
  slotTaken: 'SLOT_TAKEN',
  pendingLimit: 'PENDING_LIMIT',
  priceChanged: 'PRICE_CHANGED',
  changeNotAllowed: 'CHANGE_NOT_ALLOWED',
  offerExpired: 'OFFER_EXPIRED',
  notCovered: 'NOT_COVERED',
  couponInvalid: 'COUPON_INVALID',
  planNotUsable: 'PLAN_NOT_USABLE',
  tooManyRequests: 'TOO_MANY_REQUESTS',
  unavailable: 'UNAVAILABLE',
} as const;
export type ApiCodeValue = (typeof ApiCode)[keyof typeof ApiCode];

const STATUS: Record<ApiCodeValue, number> = {
  INVALID_INPUT: 400,
  AUTH_REQUIRED: 401,
  NOT_YOURS: 403,
  NOT_FOUND: 404,
  SLOT_TAKEN: 409,
  PENDING_LIMIT: 409,
  PRICE_CHANGED: 409,
  CHANGE_NOT_ALLOWED: 409,
  OFFER_EXPIRED: 409,
  NOT_COVERED: 422,
  COUPON_INVALID: 422,
  PLAN_NOT_USABLE: 422,
  TOO_MANY_REQUESTS: 429,
  UNAVAILABLE: 503,
};

export class ApiError extends Error {
  constructor(
    public readonly code: ApiCodeValue,
    message: string,
    public readonly details: Record<string, unknown> = {}
  ) {
    super(message);
  }
  get status(): number {
    return STATUS[this.code];
  }
}

export const invalid = (field: string, message: string): ApiError =>
  new ApiError(ApiCode.invalidInput, message, { field });

/**
 * A request the admin or worker can't do in the job's current state
 * (shown in ShineStaff, never to customers).
 */
export class AdminError extends Error {}

/** Express error handler for the app router. */
export const appErrorHandler = (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof SyntaxError && 'body' in (err as object)) {
    res.status(400).json({ error: { code: ApiCode.invalidInput, message: 'The request could not be read.', details: {} } });
    return;
  }
  console.error('[app api]', err);
  res.status(503).json({
    error: { code: ApiCode.unavailable, message: 'Something went wrong. Please try again.', details: {} },
  });
};
