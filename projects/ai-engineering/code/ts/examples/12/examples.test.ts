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

for (const name of ["matryoshka", "search"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/12/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/12/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the search example finds the document that answers the question", () => {
  const out = run(["examples/12/search.ts"]);
  // KES-DOC-001 is the answer to that question.
  expect(out).toContain("KES-DOC-001  cosine 0.5270");
  expect(out).toContain("cosine(v, v) = 1.0000");
  expect(out).toContain("cosine(v, -v) = -1.0000");
});

test("the Matryoshka example's curve is the one you can check on paper", () => {
  const out = run(["examples/12/matryoshka.ts"]);
  // 12 held-out questions, 40 documents.
  expect(out).toContain("12 questions, 40 documents");
  // At the full width every answer is in the top five.
  expect(out).toContain("384  1.0000   61440    60.0");
  // At 64 dimensions three of the twelve lose their answer from the top five.
  expect(out).toContain("64  0.7083   10240    10.0");
  // And at 8 dimensions most of them do.
  expect(out).toContain("8  0.3750    1280     1.3");
});
