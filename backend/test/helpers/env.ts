// Test-only environment: a throw-away signing secret (never a real one).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-not-for-production-0123456789';
