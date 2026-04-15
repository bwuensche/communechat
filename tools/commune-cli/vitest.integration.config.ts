import { defineConfig } from "vitest/config";

// Integration tests hit a live gateway with DEV_BOOTSTRAP_TOKEN set.
// Run with: pnpm --filter @commune/cli test:integration
// (Which exports COMMUNE_INTEGRATION=1; the suite otherwise `it.skipIf`s out.)
export default defineConfig({
  test: {
    include: ["__integration__/**/*.test.ts"],
    passWithNoTests: true,
    environment: "node",
    // Integration tests hit a live server; give them room to breathe.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
