import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeRouge1, evaluateDeterministic, mockLLMJudge } from "./evals.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 29: Evaluation Examples", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("evals.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/29/evals.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/29/evals.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("evaluates deterministic rules correctly", () => {
    const text = "Kestrel standard tier rate limit is 100 requests per minute.";
    expect(evaluateDeterministic(text, ["100", "rate limit"], ["sorry"])).toBe(
      true,
    );
    expect(evaluateDeterministic(text, ["500"], [])).toBe(false);
    expect(
      evaluateDeterministic(
        "I am sorry as an AI language model",
        ["model"],
        ["sorry"],
      ),
    ).toBe(false);
  });

  it("calculates ROUGE-1 recall and precision", () => {
    const actual = "the quick brown fox jumped over the lazy dog";
    const reference = "the brown fox jumped over a lazy dog";
    const scores = computeRouge1(actual, reference);
    expect(scores.recall).toBeGreaterThan(0.7);
    expect(scores.precision).toBeGreaterThan(0.6);
  });

  it("produces calibrated mock judge scores", () => {
    const input = "What is the timeout?";
    const reference = "The connection timeout is exactly 5000 milliseconds.";
    const goodActual =
      "The connection timeout is configured to 5000 milliseconds.";
    const badActual = "Database connection pool.";

    expect(mockLLMJudge(input, goodActual, reference).score).toBe(5);
    expect(mockLLMJudge(input, badActual, reference).score).toBe(2);
  });
});
