import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["test/helpers/testcontainers-global-setup.ts"],
    include: ["test/integration/**/*.test.ts"],
    environment: "node",
    testTimeout: 60000,
    hookTimeout: 60000,
    // Run integration test files sequentially. Test database clones share one
    // migrated template server, but Fastify/application state is still per
    // file; parallel file execution exhausts resources and can crash workers
    // on this repo.
    fileParallelism: false,
  },
});
