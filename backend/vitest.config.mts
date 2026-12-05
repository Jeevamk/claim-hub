import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // One in-memory MongoDB replica set for the whole run (replica set => transactions work)
    globalSetup: ["tests/globalSetup.ts"],
    // Per test file: test env vars + a private database
    setupFiles: ["tests/setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
