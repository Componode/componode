import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["test/helpers/testcontainers-global-setup.ts"],
    include: ["test/unit/**/*.test.ts"],
    environment: "node",
  },
});
