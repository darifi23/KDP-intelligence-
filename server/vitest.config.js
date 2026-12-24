// Vitest config — timeouts and parallelism sized for the DB-backed tests.
//
// Why this exists (2026-12-23 overnight QA: 69 passed / 16 failed, seven
// 5s timeouts, all in register/login paths):
//   - Password hashing is bcryptjs (pure JS) at cost 12 in
//     src/services/authService.js. That cost is a production security
//     choice and is NOT lowered for tests.
//   - Measured on this VM (1.5 shared CPUs): one cost-12 hash ≈ 2.1s, one
//     compare ≈ 2.5s, in isolation. The db.test.js login test alone does
//     1 hash + 2 compares ≈ 7s, so it cannot pass Vitest's default 5s
//     test timeout here even with zero contention.
//   - Four test files (audit, db, reprocess, vercel-entry) each start
//     their own mongodb-memory-server. Running files in parallel (the
//     Vitest default) puts several mongod processes plus pure-JS bcrypt
//     on ~1.5 effective CPUs, stretching every hash further and making
//     the failures timing-dependent.
// Fix: run test files serially and give DB-backed tests/hooks timeouts
// that match the real cost of the work. Assertions and production code
// are unchanged; on a normal dev machine these tests finish in a few
// seconds each and the larger timeouts are simply headroom.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // One test file at a time: avoids mongod + bcrypt CPU contention
    // on small machines (see above).
    fileParallelism: false,
    // A single register/login test legitimately needs >5s here
    // (bcrypt cost 12, pure JS). 30s keeps the failure signal real
    // while covering slow/shared hardware.
    testTimeout: 30_000,
    // beforeAll starts mongodb-memory-server, connects Mongoose, and
    // syncs indexes; afterAll stops mongod. Both can be slow under load.
    hookTimeout: 60_000,
  },
});
