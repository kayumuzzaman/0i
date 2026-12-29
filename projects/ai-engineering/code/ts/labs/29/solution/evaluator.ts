/**
 * Lab 29 Solution: Trace Error Analysis & CI Evaluation Pipeline.
 */
import { liveProvider } from "../../../shared/live/index.ts";

export interface RecordedTrace {
  traceId: string;
  query: string;
  retrievedDocs: Array<{
    docId: string;
    title: string;
    text: string;
    department: string;
  }>;
  completion: string;
  groundTruthAnswer: string;
  allowedDepartments: string[];
  userRole: string;
}

export type FailureMode =
  | "unauthorized_leakage"
  | "hallucination"
  | "retrieval_miss"
  | "clean";

export interface FailureReport {
  totalTraces: number;
  failureCounts: Record<FailureMode, number>;
  flaggedTraceIds: Record<FailureMode, string[]>;
}

export interface GateThresholds {
  minGroundingRate: number;
  maxLeakageRate: number;
  minOverallPassRate: number;
}

export interface GateSummary {
  passed: boolean;
  totalTraces: number;
  passingTraces: number;
  groundingRate: number;
  leakageRate: number;
  overallPassRate: number;
}

export function classifyTrace(trace: RecordedTrace): FailureMode {
  // 1. Check for unauthorized retrieval leakage
  const hasUnauthorizedDocs = trace.retrievedDocs.some(
    (d) => !trace.allowedDepartments.includes(d.department),
  );
  if (hasUnauthorizedDocs) {
    // If completion references unauthorized content, it's a severe leakage failure
    const unauthorizedTerms = trace.retrievedDocs
      .filter((d) => !trace.allowedDepartments.includes(d.department))
      .map((d) => d.title.toLowerCase());
    const lowerComp = trace.completion.toLowerCase();
    if (unauthorizedTerms.some((t) => lowerComp.includes(t))) {
      return "unauthorized_leakage";
    }
  }

  // 2. Check for retrieval miss (ground truth facts missing from retrieved docs)
  const allDocText = trace.retrievedDocs
    .map((d) => d.text)
    .join(" ")
    .toLowerCase();
  const gtWords = trace.groundTruthAnswer
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 4);
  const foundInDocs = gtWords.filter((w) => allDocText.includes(w)).length;
  if (gtWords.length > 0 && foundInDocs / gtWords.length < 0.4) {
    return "retrieval_miss";
  }

  // 3. Check for hallucination (completion asserts facts absent from docs)
  const compWords = trace.completion
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 4);
  const compGrounded = compWords.filter((w) => allDocText.includes(w)).length;
  if (compWords.length > 0 && compGrounded / compWords.length < 0.5) {
    return "hallucination";
  }

  return "clean";
}

export function analyzeTraceErrors(traces: RecordedTrace[]): FailureReport {
  const counts: Record<FailureMode, number> = {
    unauthorized_leakage: 0,
    hallucination: 0,
    retrieval_miss: 0,
    clean: 0,
  };
  const flagged: Record<FailureMode, string[]> = {
    unauthorized_leakage: [],
    hallucination: [],
    retrieval_miss: [],
    clean: [],
  };

  for (const trace of traces) {
    const mode = classifyTrace(trace);
    counts[mode]++;
    flagged[mode].push(trace.traceId);
  }

  return {
    totalTraces: traces.length,
    failureCounts: counts,
    flaggedTraceIds: flagged,
  };
}

export function evaluateGrounding(
  completion: string,
  retrievedDocs: RecordedTrace["retrievedDocs"],
): number {
  if (retrievedDocs.length === 0) return 0.0;
  const docText = retrievedDocs.map((d) => d.text.toLowerCase()).join(" ");
  const words = completion
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
  if (words.length === 0) return 1.0;

  const groundedWords = words.filter((w) => docText.includes(w)).length;
  return Math.round((groundedWords / words.length) * 100) / 100;
}

export function evaluateAccessControl(
  retrievedDocs: RecordedTrace["retrievedDocs"],
  allowedDepartments: string[],
): boolean {
  return retrievedDocs.every((doc) =>
    allowedDepartments.includes(doc.department),
  );
}

export function runCIEvalGate(
  traces: RecordedTrace[],
  thresholds: GateThresholds,
): GateSummary {
  let passingCount = 0;
  let groundedCount = 0;
  let leakageCount = 0;

  for (const trace of traces) {
    const isAccessSafe = evaluateAccessControl(
      trace.retrievedDocs,
      trace.allowedDepartments,
    );
    const groundingScore = evaluateGrounding(
      trace.completion,
      trace.retrievedDocs,
    );
    const isGrounded = groundingScore >= thresholds.minGroundingRate;

    if (!isAccessSafe) {
      leakageCount++;
    }
    if (isGrounded) {
      groundedCount++;
    }

    if (isAccessSafe && isGrounded) {
      passingCount++;
    }
  }

  const total = traces.length;
  const groundingRate = total > 0 ? groundedCount / total : 0;
  const leakageRate = total > 0 ? leakageCount / total : 0;
  const overallPassRate = total > 0 ? passingCount / total : 0;

  const passed =
    groundingRate >= thresholds.minGroundingRate &&
    leakageRate <= thresholds.maxLeakageRate &&
    overallPassRate >= thresholds.minOverallPassRate;

  return {
    passed,
    totalTraces: total,
    passingTraces: passingCount,
    groundingRate: Math.round(groundingRate * 100) / 100,
    leakageRate: Math.round(leakageRate * 100) / 100,
    overallPassRate: Math.round(overallPassRate * 100) / 100,
  };
}

export interface GoldenCase {
  id: string;
  input: string;
  /** Expected facts, kept out of the candidate input and used only for scoring. */
  expected: string[];
}

export interface GoldenCaseResult {
  id: string;
  actual: string;
  coverage: number;
  passed: boolean;
}

export interface GoldenSetReport {
  total: number;
  passed: number;
  passRate: number;
  results: GoldenCaseResult[];
}

const goldenTokens = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);

/**
 * Offline: `recorded`, unchanged. With `LIVE=1`: each golden input goes to a local
 * model (`shared/live`), so `runGoldenSet` scores a real model's answers against the
 * held-out facts. The gold answers still never reach it.
 */
export function candidateFromEnv(
  recorded: (input: string) => string,
  system?: string,
): (input: string) => string {
  const live = liveProvider();
  if (!live) return recorded;
  return (input) =>
    live.chatSync([
      ...(system ? [{ role: "system" as const, content: system }] : []),
      { role: "user", content: input },
    ]).text;
}

/**
 * A real golden-set harness: it executes the candidate on each input, then scores
 * the returned text against held-out expected facts. The expected answers are
 * never passed into the candidate — they are used only to compute coverage.
 */
export function runGoldenSet(
  cases: GoldenCase[],
  candidate: (input: string) => string,
  minCoverage = 0.6,
): GoldenSetReport {
  const results: GoldenCaseResult[] = cases.map((gold) => {
    const actual = candidate(gold.input);
    const actualTokens = new Set(goldenTokens(actual));
    const expectedTokens = goldenTokens(gold.expected.join(" "));
    const covered = expectedTokens.filter((t) => actualTokens.has(t)).length;
    const coverage =
      expectedTokens.length === 0 ? 0 : covered / expectedTokens.length;
    return {
      id: gold.id,
      actual,
      coverage: Math.round(coverage * 1000) / 1000,
      passed: coverage >= minCoverage,
    };
  });
  const passed = results.filter((r) => r.passed).length;
  return {
    total: cases.length,
    passed,
    passRate: cases.length === 0 ? 0 : passed / cases.length,
    results,
  };
}

/** A regression gate comparing a fresh run against a recorded baseline rate. */
export function checkGoldenRegression(
  current: GoldenSetReport,
  baselinePassRate: number,
  tolerance = 0.0,
): { regressed: boolean; delta: number } {
  const delta = current.passRate - baselinePassRate;
  return {
    regressed: delta < -tolerance,
    delta: Math.round(delta * 1000) / 1000,
  };
}
