import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 35.3: Shadow Model Comparator for Live Production Traffic", () => {
  it("computes word Jaccard similarity accurately", () => {
    const s1 = "The quick brown fox";
    const s2 = "The fast brown fox";
    // s1 words: {the, quick, brown, fox} (4)
    // s2 words: {the, fast, brown, fox} (4)
    // intersection: {the, brown, fox} (3)
    // union: {the, quick, brown, fox, fast} (5)
    // similarity: 3/5 = 0.6
    expect(exMod.computeWordJaccard(s1, s2)).toBeCloseTo(0.6);
    expect(
      exMod.computeWordJaccard("Identical text", "identical text"),
    ).toBeCloseTo(1.0);
    expect(
      exMod.computeWordJaccard("Apple orange", "Banana cherry"),
    ).toBeCloseTo(0.0);
  });

  it("evaluates live candidate response against baseline", () => {
    const comparator = new exMod.ShadowComparator(0.5);

    const comp = comparator.compare({
      requestId: "req-101",
      prompt: "Summarize Q3 earnings",
      baselineResponse:
        "Revenue grew by ten percent year over year with steady profits.",
      baselineLatencyMs: 450,
      baselineCostUsd: 0.002,
      candidateResponse:
        "Revenue grew ten percent year over year with consistent margins.",
      candidateLatencyMs: 320,
      candidateCostUsd: 0.0015,
    });

    expect(comp.requestId).toBe("req-101");
    expect(comp.latencyDeltaMs).toBe(-130); // 320 - 450 = -130ms faster
    expect(comp.costDeltaUsd).toBeCloseTo(-0.0005); // candidate is cheaper
    expect(comp.isAgreement).toBe(true);
  });

  it("aggregates metrics across shadowed queries correctly", () => {
    const comparator = new exMod.ShadowComparator(0.5);

    // Query 1: Faster, cheaper, agreeing
    comparator.compare({
      requestId: "1",
      prompt: "Q1",
      baselineResponse: "Order confirmed #101",
      baselineLatencyMs: 400,
      baselineCostUsd: 0.002,
      candidateResponse: "Your order confirmed #101",
      candidateLatencyMs: 300,
      candidateCostUsd: 0.001,
    });

    // Query 2: Slower, more expensive, diverging
    comparator.compare({
      requestId: "2",
      prompt: "Q2",
      baselineResponse: "Your flight is on schedule",
      baselineLatencyMs: 200,
      baselineCostUsd: 0.001,
      candidateResponse: "Sorry could not find flight status data",
      candidateLatencyMs: 500,
      candidateCostUsd: 0.003,
    });

    const metrics = comparator.getAggregateMetrics();
    expect(metrics.totalShadowed).toBe(2);
    // Latency deltas: (300-400 = -100) + (500-200 = +300) = +200 / 2 = +100ms
    expect(metrics.meanLatencyDeltaMs).toBe(100);
    // Net cost savings: -( (-0.001) + (+0.002) ) = -0.001
    expect(metrics.netCostSavingsUsd).toBeCloseTo(-0.001);
    // Agreement: 1 out of 2 = 50%
    expect(metrics.agreementRate).toBeCloseTo(0.5);
  });
});
