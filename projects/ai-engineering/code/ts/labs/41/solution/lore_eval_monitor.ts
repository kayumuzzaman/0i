/**
 * Lab 41 Solution: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor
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
  private metricHistory = new Map<string, number[]>();

  /** `windowSize`: how many of the latest values of a metric count for drift. */
  constructor(private readonly windowSize = 50) {}

  // Checkpoint 1: Evals
  computeRecallAtK(
    retrievedPerQuery: string[][],
    relevantPerQuery: string[][],
    k: number,
  ): number {
    if (
      retrievedPerQuery.length === 0 ||
      retrievedPerQuery.length !== relevantPerQuery.length
    ) {
      return 0;
    }

    let totalRecall = 0;
    for (let i = 0; i < retrievedPerQuery.length; i++) {
      const topK = retrievedPerQuery[i].slice(0, k);
      const relevant = relevantPerQuery[i];
      if (relevant.length === 0) continue;

      const matched = topK.filter((id) => relevant.includes(id));
      totalRecall += matched.length / relevant.length;
    }

    return totalRecall / retrievedPerQuery.length;
  }

  evaluateFaithfulness(claims: string[], context: string): FaithfulnessReport {
    if (claims.length === 0) {
      return { score: 1.0, ungroundedClaims: [] };
    }

    const contextNormalized = ` ${context.toLowerCase().replace(/[^a-z0-9]/g, " ")} `;
    const numbersInContext: string[] = context.match(/\b\d+\b/g) || [];
    const ungrounded: string[] = [];

    for (const claim of claims) {
      const words = claim
        .toLowerCase()
        .replace(/[^a-z0-9]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3);

      const numbersInClaim: string[] = claim.match(/\b\d+\b/g) || [];
      const numbersMatch = numbersInClaim.every((num) =>
        numbersInContext.includes(num),
      );

      const matches = words.filter((w) => contextNormalized.includes(` ${w} `));
      const ratio = words.length > 0 ? matches.length / words.length : 1;

      if (ratio < 0.7 || !numbersMatch) {
        ungrounded.push(claim);
      }
    }

    const groundedCount = claims.length - ungrounded.length;
    return {
      score: groundedCount / claims.length,
      ungroundedClaims: ungrounded,
    };
  }

  // Checkpoint 2: Root-Cause Diagnostics
  diagnoseFailure(trace: TraceRecord): DiagnosticResult {
    const normalize = (text: string) =>
      text.toLowerCase().replace(/\s+/g, " ").trim();
    const evidence = trace.requiredEvidence.map(normalize).filter(Boolean);
    if (evidence.length === 0) {
      throw new Error("requiredEvidence must name what the answer needs");
    }
    const prompt = normalize(trace.promptContext);

    // If the evidence did not all reach the prompt, find where it was lost.
    if (!evidence.every((needed) => prompt.includes(needed))) {
      const retrieved = trace.retrievedDocs
        .filter((doc) => doc.similarity >= 0.7)
        .map((doc) => normalize(doc.text));

      // 1. Check retrieval step
      if (!evidence.every((e) => retrieved.some((text) => text.includes(e)))) {
        return {
          rootCause: "RETRIEVAL_MISS",
          explanation:
            "Needed evidence is in no retrieved document at or above the similarity cutoff threshold (0.70).",
        };
      }

      // 2. Check context excision
      return {
        rootCause: "CONTEXT_EXCISION",
        explanation:
          "Evidence was retrieved but lost or truncated during prompt context packing.",
      };
    }

    // 3. Check generation faithfulness
    const evalResult = this.evaluateFaithfulness(
      trace.claims,
      trace.promptContext,
    );
    if (evalResult.ungroundedClaims.length > 0) {
      return {
        rootCause: "GENERATION_HALLUCINATION",
        explanation: `Model generated ungrounded assertions not supported by prompt context: ${evalResult.ungroundedClaims.join("; ")}`,
      };
    }

    return {
      rootCause: "GENERATION_HALLUCINATION",
      explanation:
        "Generated output fails quality check despite retrieved context.",
    };
  }

  // Checkpoint 3: Metric Drift & Alerting
  recordMetric(name: string, value: number): void {
    // Keep the window only: old good values would hide a new problem.
    const history = this.metricHistory.get(name) ?? [];
    this.metricHistory.set(name, [...history, value].slice(-this.windowSize));
  }

  checkMetricDrift(
    name: string,
    baselineMean: number,
    thresholdPercent = 0.15,
  ): MetricDriftReport {
    const history = this.metricHistory.get(name) || [];
    if (history.length === 0) {
      return {
        hasDrift: false,
        baseline: baselineMean,
        currentMean: baselineMean,
        delta: 0,
        driftPercentage: 0,
      };
    }

    const currentMean = history.reduce((sum, v) => sum + v, 0) / history.length;
    // Higher is better, so only a fall is drift. The sign stays: a metric that
    // got better has a negative drift.
    const delta = baselineMean - currentMean;
    const driftPercentage = baselineMean > 0 ? delta / baselineMean : 0;
    const hasDrift = driftPercentage >= thresholdPercent;

    let alertMessage: string | undefined;
    if (hasDrift) {
      const severity = driftPercentage > 0.18 ? "CRITICAL" : "WARNING";
      alertMessage = `[${severity}] Metric '${name}' drifted ${(driftPercentage * 100).toFixed(1)}% below baseline (baseline: ${baselineMean.toFixed(2)}, current: ${currentMean.toFixed(2)})`;
    }

    return {
      hasDrift,
      baseline: baselineMean,
      currentMean,
      delta,
      driftPercentage,
      alertMessage,
    };
  }
}
