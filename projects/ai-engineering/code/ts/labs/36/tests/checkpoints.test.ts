import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/ai_product_handoff.ts";

const labMod = await load<typeof LabModule>("ai_product_handoff");

describe("Lab 36: product handover, feedback eval sets and A/B testing", () => {
  it("Checkpoint 1: ROI, design-doc validation and confidence-gated handover", () => {
    const pipeline = new labMod.ProductHandoffPipeline();
    const roi = pipeline.calculateRoi(10_000, 8, 30, 1200, 400);
    expect(roi.monthlyHumanCost).toBeCloseTo(40_000);
    expect(roi.monthlySavings).toBeGreaterThan(0);
    expect(roi.paybackMonths).toBeGreaterThan(0);

    // A feature that costs more than the work it replaces never pays back.
    const loss = pipeline.calculateRoi(1000, 0.01, 10, 1200, 350);
    expect(loss.monthlySavings).toBeCloseTo(1.67 - 256.5, 2);
    expect(loss.paybackMonths).toBe(Number.POSITIVE_INFINITY);

    const doc: LabModule.DesignDoc = {
      featureName: "Support copilot",
      targetEvalScore: 0.9,
      nonAiBaselineScore: 0.7,
      tokenCostPerQuery: 0.002,
      p95LatencyMs: 1200,
      harmsIdentified: ["wrong refund advice"],
      humanFallbackPlan: "handover on low confidence",
      rolloutStrategy: "CANARY",
    };
    expect(pipeline.validateDesignDoc(doc).isValid).toBe(true);
    expect(
      pipeline.validateDesignDoc({ ...doc, featureName: "" }).isValid,
    ).toBe(false);

    const handoff = pipeline.evaluateHandoff(
      "s1",
      "u1",
      "I want a human",
      0.9,
      "draft",
    );
    expect(handoff.needsHandoff).toBe(true);
    expect(handoff.envelope?.reason).toBe("EXPLICIT_USER_REQUEST");
    expect(
      pipeline.evaluateHandoff("s2", "u2", "Where is my order?", 0.9, "draft")
        .needsHandoff,
    ).toBe(false);
    expect(
      pipeline.evaluateHandoff("s3", "u3", "Where is my order?", 0.4, "draft")
        .envelope?.reason,
    ).toBe("LOW_CONFIDENCE");
  });

  it("Checkpoint 2: feedback becomes a labelled eval set with held-out users", () => {
    const store = new labMod.FeedbackStore();
    for (let i = 0; i < 30; i++) {
      const good = i % 2 === 0;
      store.record({
        eventId: `e${i}`,
        userId: `user-${i}`,
        sessionId: `s${i}`,
        variant: good ? "A" : "B",
        rating: good ? 5 : 2,
        resolved: good,
        escalated: !good,
        ticket: `Where is order ${i}?`,
        comment: good ? "That answered my question" : "The answer was wrong",
        timestampMs: 1000 + i,
      });
    }
    const evalSet = store.buildEvalSet(0.5);
    expect(evalSet.heldOutUserIds.length).toBeGreaterThan(0);
    expect(evalSet.train.length + evalSet.heldOut.length).toBe(30);
    expect(
      evalSet.train.every((c) => !evalSet.heldOutUserIds.includes(c.userId)),
    ).toBe(true);
    expect(
      evalSet.heldOut.every((c) => evalSet.heldOutUserIds.includes(c.userId)),
    ).toBe(true);

    const all = [...evalSet.train, ...evalSet.heldOut];
    const labelled = all.find((c) => c.sourceEventId === "e0");
    expect(labelled?.expectedResolved).toBe(true);
    // The eval replays the question that the user asked. The comment came after the answer.
    expect(labelled?.input).toBe("Where is order 0?");
    const bad = all.find((c) => c.sourceEventId === "e1");
    expect(bad?.expectedResolved).toBe(false);
  });

  it("Checkpoint 3: A/B harness computes a two-proportion z-test", () => {
    const harness = new labMod.ABHarness();
    expect(harness.assign("u1")).toBe(harness.assign("u1")); // sticky
    for (let i = 0; i < 100; i++) {
      harness.recordExposure("A");
      harness.recordExposure("B");
      if (i < 20) harness.recordSuccess("A");
      if (i < 50) harness.recordSuccess("B");
    }
    const result = harness.analyze(30);
    expect(result.stats[0].rate).toBeCloseTo(0.2);
    expect(result.stats[1].rate).toBeCloseTo(0.5);
    expect(result.zScore).toBeGreaterThan(1.96);
    expect(result.pValue).toBeLessThan(0.05);
    expect(result.significant).toBe(true);
    expect(result.winner).toBe("B");

    // 20 of 100 against 32 of 100 has a p-value of about 0.053: the level asked for decides.
    const close = new labMod.ABHarness();
    for (let i = 0; i < 100; i++) {
      close.recordExposure("A");
      close.recordExposure("B");
      if (i < 20) close.recordSuccess("A");
      if (i < 32) close.recordSuccess("B");
    }
    expect(close.analyze(30, 0.1).winner).toBe("B");
    expect(close.analyze(30, 0.05).winner).toBeNull();
    expect(harness.analyze(30, 0.000001).winner).toBeNull();
  });

  it("Mutation: tied outcomes and too-small samples never declare a winner", () => {
    const tied = new labMod.ABHarness();
    for (let i = 0; i < 50; i++) {
      tied.recordExposure("A");
      tied.recordExposure("B");
      tied.recordSuccess("A");
      tied.recordSuccess("B");
    }
    const tiedResult = tied.analyze(30);
    expect(tiedResult.zScore).toBe(0);
    expect(tiedResult.significant).toBe(false);
    expect(tiedResult.winner).toBeNull();

    const small = new labMod.ABHarness();
    small.recordExposure("A");
    small.recordExposure("B");
    small.recordSuccess("B");
    expect(small.analyze(30).winner).toBeNull();

    const store = new labMod.FeedbackStore();
    expect(() =>
      store.record({
        eventId: "bad",
        userId: "u",
        sessionId: "s",
        variant: "A",
        rating: 9,
        resolved: true,
        escalated: false,
        ticket: "Where is my order?",
        comment: "x",
        timestampMs: 0,
      }),
    ).toThrow(/rating/);
  });

  it("Checkpoint 3: hands off on a request for a person, not on a bare word", () => {
    const pipeline = new labMod.ProductHandoffPipeline();
    const asks = (message: string) =>
      pipeline.evaluateHandoff("s", "u", message, 0.9, "draft").needsHandoff;
    for (const message of [
      "Can I talk to a person?",
      "I want to speak to an agent",
      "Please transfer me to a representative",
      "I need a real human",
      "agent, please",
      "Let me talk to someone",
    ]) {
      expect(asks(message), message).toBe(true);
    }
    for (const message of [
      "The agent crashed again",
      "Our user agent string is wrong",
      "Is this agentic workflow safe?",
      "The operator pattern restarts the pod",
      "How many people attend in person?",
      "Do I need an operator for Kafka?",
      "Humanize the error message",
    ]) {
      expect(asks(message), message).toBe(false);
    }
  });
});
