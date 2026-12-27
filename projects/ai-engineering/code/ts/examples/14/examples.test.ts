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

for (const name of ["pipeline", "graph", "chunking"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/14/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/14/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the pipeline example's numbers are the ones the lab reports", () => {
  const out = run(["examples/14/pipeline.ts"]);
  // The retrieval for the first recorded question, for the platform reader.
  // The two commerce/finance documents are not served to this reader.
  expect(out).toContain("Reader: kestrel-platform / engineering, support");
  expect(out).toContain("KES-DOC-001\t0.298142");
  expect(out).toContain("KES-DOC-020\t0.276026");
  expect(out).not.toContain("KES-DOC-028\t");
  expect(out).not.toContain("KES-DOC-036\t");
  // The held-out test split's metrics, measured by the shared layer.
  expect(out).toContain("Questions: 12");
  expect(out).toContain("Recall@3: 0.4167");
  expect(out).toContain("MRR: 0.4028");
  expect(out).toContain("nDCG: 0.3792");
});

test("the pipeline example cites the chunks it retrieved", () => {
  const out = run(["examples/14/pipeline.ts"]);
  expect(out).toContain("KES-DOC-001-0\tPlatform service map");
  expect(out).toContain("KES-DOC-020-0\tTicket triage label policy");
  expect(out).not.toContain("KES-DOC-028-0");
  expect(out).not.toContain("KES-DOC-036-0");
});

test("the graph example runs three components in order", () => {
  const out = run(["examples/14/graph.ts"]);
  expect(out).toContain("1. retriever");
  expect(out).toContain("2. promptBuilder");
  expect(out).toContain("3. generator");
  // The prompt the builder assembled, measured by the shared builder.
  expect(out).toContain("235 tokens");
});

test("the chunking example shows the cut deciding the evidence", () => {
  const out = run(["examples/14/chunking.ts"]);
  // The passage is long enough to split, so the cut changes the chunks...
  expect(out).toContain("fixed, chunk size 120, overlap 40: 8 chunks");
  // ...and whether the chunk ranked first carries the whole answer.
  const verdicts = out
    .split("\n")
    .filter((line) => line.includes("the model is handed the whole answer"))
    .map((line) => line.split(": ").pop());
  expect(verdicts).toContain("yes");
  expect(verdicts).toContain("no");
});
