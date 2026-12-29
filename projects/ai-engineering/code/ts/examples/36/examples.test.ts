import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ProductScopingSuite, runDemo } from "./product_scoping.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 36 Example: Building AI Products & Human Handover", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("product_scoping.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/36/product_scoping.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/36/product_scoping.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("calculates realistic ROI economics and payback period", () => {
    const suite = new ProductScopingSuite();
    const eco = suite.calculateEconomics(10000, 12, 45, 1200, 350);
    expect(eco.monthlyHumanCost).toBe(90000);
    expect(eco.monthlyAiCost).toBe(315);
    expect(eco.monthlySavings).toBe(89685);
    expect(eco.roiPercentage).toBeGreaterThan(7000);
    expect(eco.paybackMonths).toBeLessThan(1.0);
  });

  it("reports a loss and an infinite payback when the feature never pays back", () => {
    const suite = new ProductScopingSuite();
    const eco = suite.calculateEconomics(1000, 0.01, 10, 1200, 350);
    expect(eco.monthlySavings).toBeCloseTo(1.67 - 256.5, 2);
    expect(eco.roiPercentage).toBeLessThan(0);
    expect(eco.paybackMonths).toBe(Number.POSITIVE_INFINITY);
  });

  it("validates AI feature design doc against mandatory guardrails", () => {
    const suite = new ProductScopingSuite();
    const validDoc = {
      featureName: "Copilot",
      targetEvalScore: 0.9,
      nonAiBaselineScore: 0.7,
      tokenCostPerQuery: 0.01,
      p95LatencyMs: 1200,
      harmsIdentified: ["Hallucinated answers"],
      humanFallbackPlan: "Handoff to support tier",
      rolloutStrategy: "CANARY" as const,
    };
    const res = suite.validateDesignDoc(validDoc);
    expect(res.isValid).toBe(true);
    expect(res.missingItems).toHaveLength(0);

    const invalidDoc = { ...validDoc, targetEvalScore: 0.65 };
    const invalidRes = suite.validateDesignDoc(invalidDoc);
    expect(invalidRes.isValid).toBe(false);
    expect(invalidRes.missingItems).toContain(
      "targetEvalScore_must_exceed_nonAiBaseline",
    );
  });

  it("triggers confidence-gated and explicit human handover", () => {
    const suite = new ProductScopingSuite();
    // Low confidence trigger
    const lowConf = suite.evaluateTurnHandoff(
      "s1",
      "u1",
      "Explain cluster topology",
      0.45,
      "Topology is...",
    );
    expect(lowConf.needsHandoff).toBe(true);
    expect(lowConf.envelope?.reason).toBe("LOW_CONFIDENCE");

    // Explicit human request trigger
    const explicit = suite.evaluateTurnHandoff(
      "s1",
      "u1",
      "I want to speak with a human representative please",
      0.95,
      "Routing now...",
    );
    expect(explicit.needsHandoff).toBe(true);
    expect(explicit.envelope?.reason).toBe("EXPLICIT_USER_REQUEST");

    // Normal query with high confidence
    const normal = suite.evaluateTurnHandoff(
      "s1",
      "u1",
      "What is the system uptime?",
      0.92,
      "Current uptime is 99.98%.",
    );
    expect(normal.needsHandoff).toBe(false);
  });

  it("needs a request for a person, not a bare word", () => {
    const suite = new ProductScopingSuite();
    const asks = (message: string) =>
      suite.evaluateTurnHandoff("s", "u", message, 0.95, "draft").needsHandoff;
    for (const message of [
      "Can I talk to a person?",
      "I want to speak to an agent",
      "agent, please",
    ]) {
      expect(asks(message), message).toBe(true);
    }
    for (const message of [
      "The agent crashed again",
      "Our user agent string is wrong",
      "Is this agentic workflow safe?",
      "How many people attend in person?",
      "Do I need an operator for Kafka?",
    ]) {
      expect(asks(message), message).toBe(false);
    }
  });

  it("produces deterministic output matching snapshot", () => {
    const output = runDemo();
    expect(output).toContain(
      "=== Chapter 36: Building AI Products & Human Handover ===",
    );
    expect(output).toContain(
      "Status: Product economics verified, design doc passed, and handover protocol active.",
    );
  });
});

for (const name of ["baseline_first", "threshold_choice", "value_test"]) {
  it(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/36/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/36/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

it("measures the keyword baseline on the held-out split and finds the break-even accuracy", () => {
  const out = run(["examples/36/baseline_first.ts"]);
  expect(out).toContain("keyword baseline: 228/300 correct, accuracy 0.760");
  expect(out).toContain("break-even accuracy against people: 0.8504");
});

it("chooses the review threshold from labelled drafts", () => {
  const out = run(["examples/36/threshold_choice.ts"]);
  expect(out).toContain("lowest threshold with sent precision >= 0.95: 0.85");
  expect(out).toContain("95% Wilson lower bound 0.869");
});

it("reads the guardrail next to the primary metric", () => {
  const out = run(["examples/36/value_test.ts"]);
  expect(out).toContain("z = 3.70, p = 0.0002");
  expect(out).toContain("detect 0.650 -> 0.700: 1,374 tickets per arm");
});
