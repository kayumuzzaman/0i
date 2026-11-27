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

for (const name of ["pack", "memory"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/11/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/11/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the packer's arithmetic adds up on paper", () => {
  // The system section is 31 tokens; the sources are 8, 6, 11 and 12.
  expect(31 + 8 + 6 + 11 + 12).toBe(68);
  const out = run(["examples/11/pack.ts"]);
  expect(out).toContain("budget 100: 68 tokens used");
  // 31 + 8 + 6 + 11 = 56, and 56 + 12 = 68 does not fit in 60.
  expect(out).toContain("budget 60: 56 tokens used");
  // 31 + 8 + 6 = 45, and 45 + 11 = 56 does not fit in 45.
  expect(out).toContain("budget 45: 45 tokens used");
});

test("the memory store really forgets", () => {
  const out = run(["examples/11/memory.ts"]);
  expect(out).toContain("forget mem-2 -> true");
  expect(out).toContain("forget mem-2 again -> false");
  expect(out).toContain("session 2 now sees 2 facts");
  expect(out).toContain('recall "deploys" -> 0 facts');
});
