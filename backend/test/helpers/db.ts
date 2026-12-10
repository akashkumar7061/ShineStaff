import mongoose from 'mongoose';

/** Connects to a fresh, uniquely named local test database for this file. */
export const useTestDb = () => {
  const base = process.env.MONGO_TEST_URI || 'mongodb://127.0.0.1:27017';
  if (/mongodb\.net|render\.com/i.test(base)) {
    throw new Error('MONGO_TEST_URI looks like a hosted database. Tests only run on a local test database.');
  }
  const name = `shinestaff_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  beforeAll(async () => {
    await mongoose.connect(`${base}/${name}`);
    // Build unique indexes before tests rely on them.
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  });
  afterEach(async () => {
    const db = mongoose.connection.db;
    if (!db) return;
    for (const c of await db.collections()) await c.deleteMany({});
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
};
