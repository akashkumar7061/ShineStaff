// Tests run against a local MongoDB (MONGO_TEST_URI, default
// mongodb://127.0.0.1:27017). Each test file uses its own throw-away
// database and drops it afterwards. Never point this at production.
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }] },
  testTimeout: 30000,
  setupFiles: ['<rootDir>/test/helpers/env.ts'],
};
