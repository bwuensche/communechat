import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Exclude integration tests from regular test runs
    // Use `pnpm test:integration` to run integration tests
    exclude: ["**/node_modules/**", "**/dist/**", "**/__integration__/**"],
  },
});
