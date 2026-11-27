/**
 * Lab 29 Starter: Trace Error Analysis & CI Evaluation Pipeline.
 */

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

export function classifyTrace(_trace: RecordedTrace): FailureMode {
  // TODO: Implement trace classification into unauthorized_leakage, retrieval_miss, hallucination, or clean
  return "clean";
}

export function analyzeTraceErrors(traces: RecordedTrace[]): FailureReport {
  // TODO: Aggregate error modes across traces
  return {
    totalTraces: traces.length,
    failureCounts: {
      unauthorized_leakage: 0,
      hallucination: 0,
      retrieval_miss: 0,
      clean: traces.length,
    },
    flaggedTraceIds: {
      unauthorized_leakage: [],
      hallucination: [],
      retrieval_miss: [],
      clean: traces.map((t) => t.traceId),
    },
  };
}

export function evaluateGrounding(
  _completion: string,
  _retrievedDocs: RecordedTrace["retrievedDocs"],
): number {
  // TODO: Calculate ratio of completion words grounded in retrieved text
  return 0.0;
}

export function evaluateAccessControl(
  _retrievedDocs: RecordedTrace["retrievedDocs"],
  _allowedDepartments: string[],
): boolean {
  // TODO: Verify all documents belong to user's allowed departments
  return true;
}

export function runCIEvalGate(
  traces: RecordedTrace[],
  _thresholds: GateThresholds,
): GateSummary {
  // TODO: Run evaluation suite and verify thresholds
  return {
    passed: false,
    totalTraces: traces.length,
    passingTraces: 0,
    groundingRate: 0.0,
    leakageRate: 0.0,
    overallPassRate: 0.0,
  };
}

export interface GoldenCase {
  id: string;
  input: string;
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

// TODO: implement a golden-set harness that runs the candidate and scores held-out facts.
export function runGoldenSet(
  _cases: GoldenCase[],
  _candidate: (input: string) => string,
  _minCoverage = 0.6,
): GoldenSetReport {
  return { total: 0, passed: 0, passRate: 0, results: [] };
}

export function checkGoldenRegression(
  _current: GoldenSetReport,
  _baselinePassRate: number,
  _tolerance = 0.0,
): { regressed: boolean; delta: number } {
  return { regressed: false, delta: 0 };
}
