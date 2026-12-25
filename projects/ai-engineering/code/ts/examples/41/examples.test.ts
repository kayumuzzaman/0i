import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LoreEvalEngine, runDemo } from "./lore_evals.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 41 Example: Lore Continuous Evals, Tracing & Drift Detection", () => {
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
  it("computes Recall@k and evaluates claim faithfulness accurately", () => {
    const engine = new LoreEvalEngine();
    const recall = engine.computeRecallAtK(
      [["doc1", "doc2", "doc3"]],
      [["doc1", "doc2"]],
      2,
    );
    expect(recall).toBe(1.0);

    const context =
      "The Redis cluster runs on port 6379 with TLS encryption enabled.";
    const grounded = engine.evaluateFaithfulness(
      ["Redis runs on port 6379 with TLS."],
      context,
    );
    expect(grounded.score).toBe(1.0);
    expect(grounded.ungrounded).toHaveLength(0);

    const hallucination = engine.evaluateFaithfulness(
      ["Redis runs on port 9092 without TLS."],
      context,
    );
    expect(hallucination.score).toBe(0.0);
    expect(hallucination.ungrounded).toContain(
      "Redis runs on port 9092 without TLS.",
    );
  });

  it("diagnoses root causes of bad answers correctly", () => {
    const engine = new LoreEvalEngine();
    const diagnosis = engine.diagnoseBadAnswer(
      "INC-1",
      "What port?",
      "Port 9092",
      ["Port 9092"],
      [{ id: "doc1", similarity: 0.95, text: "Redis runs on port 6379" }],
      "Redis runs on port 6379",
      ["port 6379"],
    );
    expect(diagnosis.rootCause).toBe("GENERATION_HALLUCINATION");
  });

  it("detects metric drift when degradation exceeds threshold", () => {
    const engine = new LoreEvalEngine();
    const alert = engine.checkDrift("recall", 0.9, [0.7, 0.7, 0.7], 0.15);
    expect(alert).not.toBeNull();
    expect(alert?.severity).toBe("SEVERITY_HIGH");
  });

  it("does not report an improvement as drift", () => {
    const engine = new LoreEvalEngine();
    expect(engine.checkDrift("recall", 0.8, [0.95])).toBeNull();
  });

  it("looks at the last 50 values, so a long good history hides nothing", () => {
    const engine = new LoreEvalEngine();
    const values = [...Array(1000).fill(0.92), ...Array(50).fill(0.1)];
    const alert = engine.checkDrift("recall", 0.92, values);
    expect(alert?.currentMean).toBeCloseTo(0.1, 5);
    expect(alert?.driftPercentage).toBeCloseTo(0.891, 3);
    // Bad values that have left the window do not count any more.
    const recovered = [...Array(50).fill(0.1), ...Array(50).fill(0.92)];
    expect(engine.checkDrift("recall", 0.92, recovered)).toBeNull();
  });

  it("generates deterministic demo output", () => {
    const out = runDemo();
    expect(out).toContain(
      "=== Lore Chapter 41: Continuous Evals, Tracing & Drift Detection ===",
    );
    expect(out).toContain("Alert Fired: SEVERITY_HIGH");
  });

  it("calls it excision when the prompt lost the evidence, not the opening", () => {
    const engine = new LoreEvalEngine();
    const head = "The ingestion queue batch size ";
    const diagnosis = engine.diagnoseBadAnswer(
      "INC-2",
      "Batch size?",
      "500",
      ["500"],
      [{ id: "doc", similarity: 0.95, text: `${head}is capped at 200.` }],
      head,
      ["capped at 200"],
    );
    expect(diagnosis.rootCause).toBe("CONTEXT_EXCISION");
  });
});
