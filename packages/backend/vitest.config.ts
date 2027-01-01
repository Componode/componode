import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["test/helpers/testcontainers-global-setup.ts"],
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
    // Integration tests share one migrated template server and clone isolated
    // databases from it. They still run sequentially to avoid application
    // resource contention and worker crashes. Unit tests are fast enough that
    // sequential execution is acceptable.
  },
});
