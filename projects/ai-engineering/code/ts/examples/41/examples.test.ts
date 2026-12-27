import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { drift, passAt1, passHatK, triage, wilson } from "./lore_evals.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 41 example: retrieval metrics, pass^k, triage, drift", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_evals.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/41/lore_evals.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/41/lore_evals.txt", import.meta.url),
        "utf8",
      ),
    );
  });

  it("separates pass@1 from pass^k", () => {
    const cases = [
      [true, false],
      [true, true],
    ];
    expect(passAt1(cases)).toBe(0.75);
    expect(passHatK(cases, 2)).toBe(0.5);
    // C(3, 2) / C(4, 2): the same, whichever trial failed.
    expect(passHatK([[false, true, true, true]], 2)).toBe(0.5);
    expect(passHatK([[true, true, true, false]], 2)).toBe(0.5);
  });

  it("keeps a Wilson interval inside [0, 1] at 0/n and n/n", () => {
    expect(wilson(0, 8)[0]).toBe(0);
    expect(wilson(10, 10)[1]).toBeCloseTo(1, 10);
  });

  it("names the half that failed", () => {
    const base = {
      expected: "200",
      retrieved: ["a"],
      relevant: "a",
      handed: "capped at 200",
      answer: "500",
    };
    expect(triage(base)).toBe("generation");
    expect(triage({ ...base, retrieved: ["b"] })).toBe("retrieval_miss");
    expect(triage({ ...base, handed: "no number" })).toBe("context_lost");
  });

  it("never calls an improvement drift", () => {
    expect(drift(0.5, [0.9], 0.15).alert).toBe(false);
  });
});
