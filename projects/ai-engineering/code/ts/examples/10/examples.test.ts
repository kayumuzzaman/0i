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

for (const name of ["anatomy", "scoring"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/10/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/10/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the anatomy example prints every section in the shared order", () => {
  const out = run(["examples/10/anatomy.ts"]);
  const order = [
    "## ROLE",
    "## TASK",
    "## CONTEXT",
    "## EXAMPLES",
    "## CONSTRAINTS",
    "## OUTPUT FORMAT",
  ];
  let last = -1;
  for (const heading of order) {
    const at = out.indexOf(heading);
    expect(at, heading).toBeGreaterThan(last);
    last = at;
  }
  expect(out).toContain("Content hash: 1f75cb5f88f71dec");
});

test("the scoring example's numbers are the ones you can check on paper", () => {
  const out = run(["examples/10/scoring.ts"]);
  // 12 tickets, 10 of them right.
  expect(out).toContain("Tickets: 12");
  expect(out).toContain("Accuracy: 0.8333");
  // 4 of the 5 real bugs were found, and nothing else was called a bug.
  expect(out).toContain("Precision (bug): 1.0000");
  expect(out).toContain("Recall (bug): 0.8000");
  expect(out).toContain("F1 (bug): 0.8889");
  // The confusion matrix's rows are the true labels.
  expect(out).toContain("bug\t4\t0\t1");
});
