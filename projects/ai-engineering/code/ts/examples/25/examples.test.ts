import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { amountFor, boxProblem, toPixels } from "./grounding.ts";
import {
  claudeTokens,
  geminiTileTokens,
  openaiPatchTokens,
  openaiTileTokens,
} from "./vision_budget.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

for (const name of ["vision_budget", "grounding"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/25/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/25/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the token rules reproduce the providers' documented examples", () => {
  expect(openaiPatchTokens(2048, 2048)).toEqual({
    size: "1600x1600",
    tokens: 3000,
  });
  expect(openaiTileTokens(2048, 2048).tokens).toBe(765);
  expect(claudeTokens(1920, 1080, "standard")).toEqual({
    size: "1456x819",
    tokens: 1560,
  });
  expect(claudeTokens(200, 200, "high").tokens).toBe(64);
  expect(geminiTileTokens(960, 540).tiles).toBe(6);
});

test("boxes are validated before they are scaled", () => {
  expect(boxProblem([10, 10, 5, 20])).toBe("empty or inverted");
  expect(boxProblem([0, 0, 1001, 10])).toBe("outside 0-1000");
  expect(toPixels([500, 500, 1000, 1000])).toEqual([877, 620, 1754, 1240]);
});

test("the amounts are read from the OCR words, not typed in", () => {
  expect(
    ["Compute", "Storage", "Subtotal", "VAT", "Total"].map(amountFor),
  ).toEqual(["912.00", "158.40", "1,070.40", "214.08", "1,284.48"]);
});
