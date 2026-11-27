import { defineConfig } from "vitest/config";

// Same tag convention as vitest.config.ts: only offline tests run for pnpm ex / lab / project.
export default defineConfig({
  test: {
    include: [
      "exercises/*/tests/**/*.test.ts",
      "labs/*/tests/**/*.test.ts",
      "capstone/tests/v[0-7]/**/*.test.ts",
      "projects/*/tests/**/*.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/*.local.test.ts", "**/*.live.test.ts"],
  },
});
