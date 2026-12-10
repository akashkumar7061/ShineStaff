// Secrets the server can't run without. There is deliberately no fallback
// value: a default JWT secret in the code would let anyone who reads the code
// sign an admin token.

export const jwtSecret = (): string => {
  const s = process.env.JWT_SECRET;
  if (!s || s.trim().length === 0) {
    throw new Error('JWT_SECRET is not set. Set it in the environment (e.g. on Render).');
  }
  return s;
};

/** Called once at start-up so a missing secret stops the server early. */
export const checkSecrets = (): void => {
  const s = jwtSecret();
  if (s.length < 32) {
    console.warn('[security] JWT_SECRET is shorter than 32 characters; use a long random value.');
  }
};
