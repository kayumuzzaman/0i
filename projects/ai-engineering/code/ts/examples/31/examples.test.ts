import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  aggregateTrace,
  computeSemanticDrift,
  diagnoseTrace,
  type Span,
} from "./observability.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 31 Example: Observability Pipeline", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("observability.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/31/observability.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/31/observability.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("aggregates tokens, latencies, and costs correctly", () => {
    const spans: Span[] = [
      {
        spanId: "1",
        name: "root",
        durationMs: 500,
        status: "OK",
        attributes: {},
      },
      {
        spanId: "2",
        parentSpanId: "1",
        name: "llm",
        durationMs: 300,
        status: "OK",
        attributes: { promptTokens: 1000, completionTokens: 200 },
      },
    ];
    const metrics = aggregateTrace(spans);
    expect(metrics.totalDurationMs).toBe(500);
    expect(metrics.totalTokens).toBe(1200);
    expect(metrics.estimatedCostUsd).toBe(0.006);
    expect(metrics.errorCount).toBe(0);
  });

  it("diagnoses retrieval failure", () => {
    const spans: Span[] = [
      {
        spanId: "rag-1",
        name: "rag.search",
        durationMs: 50,
        status: "OK",
        attributes: { retrievalHits: 0 },
      },
    ];
    const diag = diagnoseTrace(spans);
    expect(diag.stage).toBe("STAGE_2_RETRIEVAL");
    expect(diag.culpritSpanId).toBe("rag-1");
  });

  it("computes cosine distance for semantic drift", () => {
    const a = [1, 0, 0];
    const b = [0, 1, 0];
    expect(computeSemanticDrift(a, b)).toBe(1.0);

    const identical = [1, 2, 3];
    expect(computeSemanticDrift(identical, identical)).toBe(0.0);
  });
});
