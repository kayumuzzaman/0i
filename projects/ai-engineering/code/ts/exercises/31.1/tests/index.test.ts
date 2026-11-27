import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 31.1: OpenTelemetry Trace Tree Aggregator", () => {
  it("aggregates nominal trace spans correctly", () => {
    const spans: ExModule.Span[] = [
      { spanId: "s1", name: "root", durationMs: 450, status: "OK" },
      {
        spanId: "s2",
        parentSpanId: "s1",
        name: "llm",
        durationMs: 300,
        status: "OK",
        promptTokens: 1000,
        completionTokens: 200,
      },
    ];

    const result = exMod.aggregateTraceTree(spans);
    expect(result.totalDurationMs).toBe(450);
    expect(result.totalTokens).toBe(1200);
    expect(result.estimatedCostUsd).toBe(0.006);
    expect(result.failedSpanIds).toEqual([]);
  });

  it("identifies failed spans and records errors", () => {
    const spans: ExModule.Span[] = [
      { spanId: "s1", name: "root", durationMs: 1200, status: "ERROR" },
      {
        spanId: "s2",
        parentSpanId: "s1",
        name: "tool",
        durationMs: 800,
        status: "ERROR",
      },
    ];

    const result = exMod.aggregateTraceTree(spans);
    expect(result.failedSpanIds).toEqual(["s1", "s2"]);
  });
});
