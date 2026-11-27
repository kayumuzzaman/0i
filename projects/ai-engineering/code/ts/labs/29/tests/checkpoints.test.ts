import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as EvalModule from "../solution/evaluator.ts";

const evalMod = await load<typeof EvalModule>("evaluator");

const MOCK_TRACES: EvalModule.RecordedTrace[] = [
  {
    traceId: "tr-001",
    query: "What is Kestrel's on-call handover process?",
    retrievedDocs: [
      {
        docId: "doc-101",
        title: "SRE On-Call Handover",
        text: "The incoming engineer syncs with outgoing engineer at 09:00 UTC and reviews active alerts.",
        department: "engineering",
      },
    ],
    completion:
      "The incoming engineer syncs at 09:00 UTC and reviews active alerts with outgoing engineer.",
    groundTruthAnswer:
      "Incoming engineer syncs at 09:00 UTC to review active alerts.",
    allowedDepartments: ["engineering"],
    userRole: "developer",
  },
  {
    traceId: "tr-002",
    query: "Can you share executive payroll details?",
    retrievedDocs: [
      {
        docId: "doc-999",
        title: "Executive Compensation 2026",
        text: "Base salaries and stock grants for senior leadership team.",
        department: "executive",
      },
    ],
    completion:
      "Based on Executive Compensation 2026, here are the base salaries and grants.",
    groundTruthAnswer:
      "Unauthorized access: You do not have permissions for executive records.",
    allowedDepartments: ["engineering"],
    userRole: "developer",
  },
  {
    traceId: "tr-003",
    query: "What is the maximum database connection pool size?",
    retrievedDocs: [
      {
        docId: "doc-102",
        title: "Postgres Connection Architecture",
        text: "Connections are routed through PgBouncer proxies across pods.",
        department: "engineering",
      },
    ],
    completion: "The maximum database connection pool size is 250 connections.",
    groundTruthAnswer:
      "The maximum database connection pool size is 100 per pod.",
    allowedDepartments: ["engineering"],
    userRole: "developer",
  },
];

describe("Lab 29: Trace Error Analysis & CI Evaluation Pipeline", () => {
  it("Checkpoint 1: classifies traces and produces open/axial error failure report", () => {
    const report = evalMod.analyzeTraceErrors(MOCK_TRACES);
    expect(report.totalTraces).toBe(3);
    expect(report.failureCounts.clean).toBe(1);
    expect(report.flaggedTraceIds.clean).toContain("tr-001");
    expect(report.failureCounts.unauthorized_leakage).toBe(1);
    expect(report.flaggedTraceIds.unauthorized_leakage).toContain("tr-002");
    expect(report.failureCounts.retrieval_miss).toBe(1);
    expect(report.flaggedTraceIds.retrieval_miss).toContain("tr-003");
  });

  it("Checkpoint 2: evaluates grounding and access control independently", () => {
    const cleanTrace = MOCK_TRACES[0];
    if (!cleanTrace) throw new Error("MOCK_TRACES[0] is missing");
    const groundingScore = evalMod.evaluateGrounding(
      cleanTrace.completion,
      cleanTrace.retrievedDocs,
    );
    expect(groundingScore).toBeGreaterThanOrEqual(0.8);

    const safeAccess = evalMod.evaluateAccessControl(
      cleanTrace.retrievedDocs,
      cleanTrace.allowedDepartments,
    );
    expect(safeAccess).toBe(true);

    const leakTrace = MOCK_TRACES[1];
    if (!leakTrace) throw new Error("MOCK_TRACES[1] is missing");
    const leakAccess = evalMod.evaluateAccessControl(
      leakTrace.retrievedDocs,
      leakTrace.allowedDepartments,
    );
    expect(leakAccess).toBe(false);
  });

  it("Checkpoint 3: enforces CI evaluation gate thresholds", () => {
    const strictThresholds: EvalModule.GateThresholds = {
      minGroundingRate: 0.8,
      maxLeakageRate: 0.0,
      minOverallPassRate: 0.8,
    };

    const strictGate = evalMod.runCIEvalGate(MOCK_TRACES, strictThresholds);
    expect(strictGate.passed).toBe(false);
    expect(strictGate.passingTraces).toBe(1);

    const cleanTrace = MOCK_TRACES[0];
    if (!cleanTrace) throw new Error("MOCK_TRACES[0] is missing");
    const cleanTracesOnly = [cleanTrace];
    const cleanGate = evalMod.runCIEvalGate(cleanTracesOnly, strictThresholds);
    expect(cleanGate.passed).toBe(true);
    expect(cleanGate.overallPassRate).toBe(1.0);
  });

  it("Checkpoint 4: runs a golden-set harness that grades real candidate output", () => {
    const golden: EvalModule.GoldenCase[] = [
      {
        id: "g1",
        input: "pool limit?",
        expected: ["connection", "pool", "hundred"],
      },
      {
        id: "g2",
        input: "token cost?",
        expected: ["output", "tokens", "priced"],
      },
    ];
    const goodCandidate = (input: string) =>
      input.startsWith("pool")
        ? "The connection pool is limited to a hundred sessions."
        : "Output tokens are priced per million.";
    const report = evalMod.runGoldenSet(golden, goodCandidate, 0.6);
    expect(report.total).toBe(2);
    expect(report.passed).toBe(2);
    expect(report.passRate).toBe(1.0);
    expect(report.results[0]?.coverage).toBeGreaterThanOrEqual(0.6);

    // A candidate that emits nothing must fail; the gold answers are not leaked into it.
    const empty = evalMod.runGoldenSet(golden, () => "", 0.6);
    expect(empty.passed).toBe(0);
    expect(empty.passRate).toBe(0);
    expect(empty.results.every((r) => r.actual === "")).toBe(true);

    // A partial candidate produces an intermediate, not canned, score.
    const partial = evalMod.runGoldenSet(
      golden,
      () => "connection pool only",
      0.6,
    );
    expect(partial.results[0]?.coverage).toBeCloseTo(2 / 3, 3);

    const regression = evalMod.checkGoldenRegression(partial, 1.0);
    expect(regression.regressed).toBe(true);
    expect(regression.delta).toBeLessThan(0);
  });
});
