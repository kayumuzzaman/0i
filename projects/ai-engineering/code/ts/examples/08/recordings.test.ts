import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

function run(args: string[]): string {
  return execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", ...args],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, LIVE: "" },
    },
  );
}

for (const name of ["effort-request", "reasoning-cost"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/08/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/08/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the lab 08 replay matches its recording and the Python track", () => {
  const expected = readFileSync(
    new URL("../../labs/08/run.txt", import.meta.url),
    "utf8",
  );
  expect(run(["labs/08/run.ts", "--solution"])).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL("../../../py/labs/08/run.txt", import.meta.url),
      "utf8",
    ),
  );
});
