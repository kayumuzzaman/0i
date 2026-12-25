import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/lore_eval_monitor.ts";

const labMod = await load<typeof LabModule>("lore_eval_monitor");

describe("Lab 41: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor", () => {
  it("Checkpoint 1: computes Recall@k and evaluates claim faithfulness", () => {
    const monitor = new labMod.LoreEvalMonitor();

    // 1. Recall@k
    const retrieved = [
      ["doc_auth", "doc_rbac", "doc_oauth"],
      ["doc_sql", "doc_mongo", "doc_redis"],
    ];
    const relevant = [
      ["doc_auth", "doc_saml"],
      ["doc_redis", "doc_cache"],
    ];
    // query 1: matched doc_auth (1/2 = 0.5)
    // query 2: matched doc_redis (1/2 = 0.5)
    const recallAt3 = monitor.computeRecallAtK(retrieved, relevant, 3);
    expect(recallAt3).toBeCloseTo(0.5, 2);

    // 2. Faithfulness
    const context =
      "Lore encrypts all database backups using AES-256-GCM. Backups are stored in eu-west-1.";
    const faithfulClaims = ["Lore encrypts database backups with AES-256-GCM."];
    const report1 = monitor.evaluateFaithfulness(faithfulClaims, context);
    expect(report1.score).toBe(1.0);
    expect(report1.ungroundedClaims).toHaveLength(0);

    const hallucinatedClaims = [
      "Lore encrypts database backups with AES-256-GCM.",
      "Backups are stored unencrypted in us-east-2.",
    ];
    const report2 = monitor.evaluateFaithfulness(hallucinatedClaims, context);
    expect(report2.score).toBe(0.5);
    expect(report2.ungroundedClaims).toHaveLength(1);
    expect(report2.ungroundedClaims[0]).toContain("us-east-2");
  });

  it("Checkpoint 2: diagnoses bad answers through trace span waterfall analysis", () => {
    const monitor = new labMod.LoreEvalMonitor();

    // 1. Retrieval Miss
    const resMiss = monitor.diagnoseFailure({
      query: "How to rotate Redis credentials?",
      response: "Unknown service.",
      requiredEvidence: ["rotate redis"],
      claims: ["Unknown service."],
      promptContext: "Empty context.",
      retrievedDocs: [
        {
          id: "doc_kafka",
          similarity: 0.42,
          text: "Kafka broker configuration",
        },
      ],
    });
    expect(resMiss.rootCause).toBe("RETRIEVAL_MISS");
    expect(resMiss.explanation).toContain("cutoff threshold");

    // 2. Context Excision
    const resExcision = monitor.diagnoseFailure({
      query: "How to rotate Redis credentials?",
      response: "Restart the node.",
      requiredEvidence: ["vault secret write redis/creds"],
      claims: ["Restart the node."],
      promptContext: "Kafka broker configuration and cluster topology.",
      retrievedDocs: [
        {
          id: "doc_redis_auth",
          similarity: 0.94,
          text: "Rotate Redis passwords using vault secret write redis/creds.",
        },
      ],
    });
    expect(resExcision.rootCause).toBe("CONTEXT_EXCISION");
    expect(resExcision.explanation).toContain(
      "truncated during prompt context",
    );

    // 3. Generation Hallucination
    const resHallucination = monitor.diagnoseFailure({
      query: "What port does Redis run on?",
      response: "Redis runs on port 9092 without TLS.",
      requiredEvidence: ["port 6379"],
      claims: ["Redis runs on port 9092 without TLS."],
      promptContext:
        "Redis cluster runs on port 6379 with TLS encryption enabled.",
      retrievedDocs: [
        {
          id: "doc_redis_spec",
          similarity: 0.96,
          text: "Redis cluster runs on port 6379 with TLS encryption enabled.",
        },
      ],
    });
    expect(resHallucination.rootCause).toBe("GENERATION_HALLUCINATION");
    expect(resHallucination.explanation).toContain("ungrounded assertions");
  });

  it("Checkpoint 3: detects metric drift and fires structured alerts", () => {
    const monitor = new labMod.LoreEvalMonitor();

    // Record stable metrics (no drift)
    for (let i = 0; i < 20; i++) {
      monitor.recordMetric("faithfulness_p95", 0.94);
    }
    const stable = monitor.checkMetricDrift("faithfulness_p95", 0.95, 0.15);
    expect(stable.hasDrift).toBe(false);
    expect(stable.alertMessage).toBeUndefined();

    // Simulate metric drop
    const monitorDrift = new labMod.LoreEvalMonitor();
    for (let i = 0; i < 20; i++) {
      monitorDrift.recordMetric("faithfulness_p95", 0.72);
    }
    const drifted = monitorDrift.checkMetricDrift(
      "faithfulness_p95",
      0.95,
      0.15,
    );
    expect(drifted.hasDrift).toBe(true);
    expect(drifted.driftPercentage).toBeGreaterThan(0.2);
    expect(drifted.alertMessage).toContain("[CRITICAL]");
    expect(drifted.alertMessage).toContain("drifted 24.2% below baseline");
  });

  it("Checkpoint 3: does not report an improvement as drift", () => {
    const monitor = new labMod.LoreEvalMonitor();
    for (let i = 0; i < 30; i++) monitor.recordMetric("recall", 0.95);
    const report = monitor.checkMetricDrift("recall", 0.8);
    expect(report.currentMean).toBeCloseTo(0.95, 5);
    expect(report.hasDrift).toBe(false);
    expect(report.alertMessage).toBeUndefined();
  });

  it("Checkpoint 3: a long good history does not hide a new problem", () => {
    const monitor = new labMod.LoreEvalMonitor();
    for (let i = 0; i < 1000; i++) monitor.recordMetric("recall", 0.92);
    for (let i = 0; i < 50; i++) monitor.recordMetric("recall", 0.1);
    const report = monitor.checkMetricDrift("recall", 0.92);
    expect(report.hasDrift).toBe(true);
    expect(report.currentMean).toBeCloseTo(0.1, 5);

    const small = new labMod.LoreEvalMonitor(3);
    for (const v of [0.1, 0.9, 0.9, 0.9]) small.recordMetric("recall", v);
    expect(small.checkMetricDrift("recall", 0.9).currentMean).toBeCloseTo(0.9);
  });

  it("Checkpoint 2: asks whether the needed evidence reached the prompt", () => {
    const monitor = new labMod.LoreEvalMonitor();
    const head = "Runbook 7: rotating Redis credentials. ";
    const step = "Never restart the node during rotation.";
    const diagnose = (promptContext: string, docs: Array<[number, string]>) =>
      monitor.diagnoseFailure({
        query: "Can I restart during rotation?",
        response: "Yes.",
        claims: ["Yes, restart the node."],
        requiredEvidence: [step],
        promptContext,
        retrievedDocs: docs.map(([similarity, text], i) => ({
          id: `d${i}`,
          similarity,
          text,
        })),
      }).rootCause;

    // Cut right before the key instruction: the first 30 characters survive.
    expect(diagnose(head, [[0.95, head + step]])).toBe("CONTEXT_EXCISION");
    // The top document was dropped, but another one delivered the evidence.
    expect(
      diagnose(step, [
        [0.95, head],
        [0.9, step],
      ]),
    ).toBe("GENERATION_HALLUCINATION");
    // A high score on the wrong document is still a retrieval miss.
    expect(diagnose(head, [[0.95, head]])).toBe("RETRIEVAL_MISS");
  });
});
