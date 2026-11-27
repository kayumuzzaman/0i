import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

for (const name of ["temperature", "penalty", "context", "truncation"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const output = execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", `examples/05/${name}.ts`],
      { cwd: root, encoding: "utf8", timeout: 10_000 },
    );
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(output).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/05/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}
