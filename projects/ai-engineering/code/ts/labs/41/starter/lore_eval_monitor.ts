/**
 * Lab 41 Starter: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor
 * Complete the TODO sections to pass all checkpoints.
 */

export interface FaithfulnessReport {
  score: number;
  ungroundedClaims: string[];
}

export interface TraceRecord {
  query: string;
  response: string;
  claims: string[];
  /** The passages a correct answer needs, quoted from the source. */
  requiredEvidence: string[];
  promptContext: string;
  retrievedDocs: Array<{ id: string; similarity: number; text: string }>;
}

export type FailureRootCause =
  | "RETRIEVAL_MISS"
  | "CONTEXT_EXCISION"
  | "GENERATION_HALLUCINATION";

export interface DiagnosticResult {
  rootCause: FailureRootCause;
  explanation: string;
}

export interface MetricDriftReport {
  hasDrift: boolean;
  baseline: number;
  currentMean: number;
  delta: number;
  driftPercentage: number;
  alertMessage?: string;
}

export class LoreEvalMonitor {
  /** `windowSize`: how many of the latest values of a metric count for drift. */
  constructor(windowSize = 50) {
    void windowSize; // Part of the lab API; the window is a TODO.
  }

  // Checkpoint 1: Evals
  computeRecallAtK(
    _retrievedPerQuery: string[][],
    _relevantPerQuery: string[][],
    _k: number,
  ): number {
    // TODO: Calculate average Recall@k across queries
    return 0;
  }

  evaluateFaithfulness(
    _claims: string[],
    _context: string,
  ): FaithfulnessReport {
    // TODO: Compute proportion of grounded claims and identify ungrounded statements
    return { score: 0, ungroundedClaims: [] };
  }

  // Checkpoint 2: Root-Cause Diagnostics
  diagnoseFailure(_trace: TraceRecord): DiagnosticResult {
    // TODO: Diagnose failure into RETRIEVAL_MISS, CONTEXT_EXCISION, or GENERATION_HALLUCINATION,
    // by whether the required evidence was retrieved and reached the prompt
    return { rootCause: "RETRIEVAL_MISS", explanation: "Not implemented" };
  }

  // Checkpoint 3: Metric Drift & Alerting
  recordMetric(_name: string, _value: number): void {
    // TODO: Record observation in metric history, and keep only the last windowSize values
  }

  checkMetricDrift(
    _name: string,
    _baselineMean: number,
    _thresholdPercent = 0.15,
  ): MetricDriftReport {
    // TODO: Calculate the mean of the window, the drop below the baseline (with its sign:
    // an improvement is no drift), and an alert if the drop reaches the threshold
    return {
      hasDrift: false,
      baseline: 0,
      currentMean: 0,
      delta: 0,
      driftPercentage: 0,
    };
  }
}
