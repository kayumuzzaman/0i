import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  EFFORTS,
  EXAMPLE_PRICE,
  PROVENANCE,
  QUESTIONS,
  type Question,
} from "../recordings.ts";
import type * as Solution from "../solution/index.ts";

const { isCorrect, answersDiffer, compareReasoning, routeEffort } =
  await load<typeof Solution>("index");

const policy: Solution.RoutingPolicy = {
  thresholds: { low: 0.2, medium: 0.5, high: 0.8 },
  multiStep: 3,
  maxCostUsd: 1,
  maxLatencyMs: 60_000,
  estimates: {
    none: { costUsd: 0.0003, latencyMs: 500 },
    low: { costUsd: 0.004, latencyMs: 1100 },
    medium: { costUsd: 0.009, latencyMs: 2000 },
    high: { costUsd: 0.02, latencyMs: 3600 },
  },
};

describe("checkpoint 1: compare answers with and without thinking", () => {
  it("test_compare_reasoning_outputs_differ", () => {
    expect(PROVENANCE).toContain("not model measurements");
    expect(answersDiffer(QUESTIONS, "none", "high")).toEqual([
      "decimals",
      "bat-and-ball",
      "weekdays",
      "schedule",
    ]);
    expect(answersDiffer(QUESTIONS, "medium", "high")).toEqual(["schedule"]);
    expect(answersDiffer(QUESTIONS, "low", "low")).toEqual([]);
  });
  it("normalises answers before comparing", () => {
    expect(isCorrect("  canberra. ", "Canberra")).toBe(true);
    expect(isCorrect("New  York\n", "new york")).toBe(true);
    expect(isCorrect("9.11", "9.1")).toBe(false);
    expect(isCorrect("5..", "5")).toBe(false);
    const q: Question = structuredClone(QUESTIONS[1]);
    q.runs.high.answer = " CANBERRA.";
    expect(answersDiffer([q], "none", "high")).toEqual([]);
  });
});

describe("checkpoint 2: accuracy, cost and latency per effort", () => {
  it("test_cost_latency_tracked", () => {
    const rows = compareReasoning(QUESTIONS, EFFORTS, EXAMPLE_PRICE);
    expect(rows.map((r) => [r.effort, r.correct, r.total])).toEqual([
      ["none", 2, 6],
      ["low", 4, 6],
      ["medium", 5, 6],
      ["high", 6, 6],
    ]);
    const expected = [
      [0.00138, 408.333, 0],
      [0.01968, 1016.667, 1220],
      [0.05148, 1866.667, 3340],
      [0.11058, 3483.333, 7280],
    ];
    rows.forEach((row, i) => {
      expect(row.accuracy).toBeCloseTo(row.correct / 6, 9);
      expect(row.costUsd).toBeCloseTo(expected[i][0], 9);
      expect(row.meanLatencyMs).toBeCloseTo(expected[i][1], 2);
      expect(row.reasoningTokens).toBe(expected[i][2]);
    });
  });
  it("keeps the requested order and bills reasoning at the output price", () => {
    const one = [QUESTIONS[5]];
    const [high, none] = compareReasoning(one, ["high", "none"], {
      inputPerMTok: 0,
      outputPerMTok: 1_000_000,
    });
    expect(high.effort).toBe("high");
    expect(high.costUsd).toBeCloseTo(3204, 6);
    expect(none.costUsd).toBeCloseTo(4, 6);
  });
  it("rejects empty or incomplete inputs", () => {
    expect(() => compareReasoning([], EFFORTS, EXAMPLE_PRICE)).toThrow(Error);
    expect(() => compareReasoning(QUESTIONS, [], EXAMPLE_PRICE)).toThrow(Error);
    const missing = structuredClone(QUESTIONS[0]) as Question;
    delete (missing.runs as Partial<Question["runs"]>).high;
    expect(() => compareReasoning([missing], ["high"], EXAMPLE_PRICE)).toThrow(
      Error,
    );
  });
});

describe("checkpoint 3: the effort router", () => {
  it("test_effort_router_routes_correctly", () => {
    const route = (complexity: number, steps = 1) =>
      routeEffort({ complexity, steps }, policy);
    expect(route(0)).toBe("none");
    expect(route(0.1)).toBe("none");
    expect(route(0.2)).toBe("low");
    expect(route(0.3)).toBe("low");
    expect(route(0.5)).toBe("medium");
    expect(route(0.79)).toBe("medium");
    expect(route(0.8)).toBe("high");
    expect(route(1)).toBe("high");
    expect(route(0.3, 3)).toBe("medium");
    expect(route(0.1, 4)).toBe("medium");
    expect(route(0.9, 5)).toBe("high");
  });
  it("steps down to stay within the cost and latency budget", () => {
    const task = { complexity: 0.9, steps: 1 };
    expect(routeEffort(task, { ...policy, maxLatencyMs: 2500 })).toBe("medium");
    expect(routeEffort(task, { ...policy, maxLatencyMs: 3600 })).toBe("high");
    expect(routeEffort(task, { ...policy, maxCostUsd: 0.005 })).toBe("low");
    expect(() => routeEffort(task, { ...policy, maxCostUsd: 0.0001 })).toThrow(
      Error,
    );
  });
  it("rejects an invalid task analysis", () => {
    for (const complexity of [-0.1, 1.2, Number.NaN]) {
      expect(() => routeEffort({ complexity, steps: 1 }, policy)).toThrow(
        Error,
      );
    }
    for (const steps of [0, 1.5, -2]) {
      expect(() => routeEffort({ complexity: 0.5, steps }, policy)).toThrow(
        Error,
      );
    }
  });
});
