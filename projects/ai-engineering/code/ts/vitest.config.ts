import { defineConfig } from "vitest/config";

// Test tags are a file-name convention (spec section 12):
//   *.test.ts        offline: no network, no key, no model. The default.
//   *.local.test.ts  needs a local service (for example Ollama). `pnpm test:local`, LIVE=1.
//   *.live.test.ts   calls a paid API. `pnpm test:live`, LIVE=1 and a key.
export default defineConfig({
  test: {
    include: [
      "scripts/**/*.test.ts",
      "examples/**/*.test.ts",
      "shared/**/*.test.ts",
      // Standalone versions of chapter snippets (NAV4 C3).
      "snippets/**/*.test.ts",
      // The part projects' top-level acceptance runners. Each one is
      // self-contained: it imports its project's reference solution directly,
      // so it needs no BOOK_TARGET and no runner.
      "projects/*-acceptance.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/*.local.test.ts", "**/*.live.test.ts"],
  },
});
