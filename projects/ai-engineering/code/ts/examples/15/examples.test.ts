import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

test("reranker-before-after matches its recording and the Python track", () => {
  const expected = readFileSync(
    new URL("reranker-before-after.txt", import.meta.url),
    "utf8",
  );
  expect(run(["examples/15/reranker-before-after.ts"])).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL(
        "../../../py/examples/15/reranker-before-after.txt",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});

test("reranking does not change recall@k but improves MRR and nDCG on the held-out split", () => {
  const out = run(["examples/15/reranker-before-after.ts"]);
  expect(out).toContain("Held-out questions: 12, k = 5");
  expect(out).toContain("before      0.5000      0.4236    0.4151");
  expect(out).toContain("after       0.5000      0.5833    0.5189");
});
