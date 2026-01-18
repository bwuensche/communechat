import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only run integration tests
    include: ["src/__integration__/**/*.test.ts"],

    // Run tests sequentially to share gateway server instance
    sequence: {
      shuffle: false,
    },
    pool: "forks",
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },

    // Global setup/teardown for starting server and database
    globalSetup: ["./src/__integration__/global-setup.ts"],

    // Longer timeout for integration tests
    testTimeout: 30000,
    hookTimeout: 60000,

    // Environment variables for test database
    env: {
      NODE_ENV: "test",
      DATABASE_TEST_URL:
        "postgresql://commune:commune@127.0.0.1:5433/commune_test",
      JWT_SECRET: "test-jwt-secret-for-integration-tests",
      ALLOWED_ORIGINS: "http://localhost:3000,http://127.0.0.1:3000",
    },
  },
});
