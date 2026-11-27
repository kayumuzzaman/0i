import { defineConfig } from "vitest/config";

// `pnpm test:local` / `pnpm test:live`: the opt-in tags, selected by file name.
const tag = process.env.BOOK_TAG === "live" ? "live" : "local";
export default defineConfig({
  test: { include: [`**/*.${tag}.test.ts`], exclude: ["**/node_modules/**"] },
});
