/// <reference path="./vitest.d.ts" />
import { afterAll, afterEach, beforeAll, inject } from "vitest";
import mongoose from "mongoose";
import os from "node:os";
import path from "node:path";
import { rm } from "node:fs/promises";

// Set before any app module is imported, because src/config/env.ts validates on load.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = inject("mongoUri");
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
process.env.JWT_EXPIRES_IN = "1h";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.BCRYPT_ROUNDS = "4";
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `claimhub-test-uploads-${process.env.VITEST_POOL_ID ?? "0"}`);
process.env.MAX_UPLOAD_MB = "1";

beforeAll(async () => {
  // Test files run in parallel workers: give each worker its own database.
  await mongoose.connect(inject("mongoUri"), {
    dbName: `claimhub_test_${process.env.VITEST_POOL_ID ?? "0"}`,
  });
  // Build unique indexes up front so duplicate-key tests are deterministic
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

afterEach(async () => {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
});

afterAll(async () => {
  // Windows can briefly report ENOTEMPTY while files are released; rm retries those errors
  await rm(process.env.UPLOAD_DIR!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
