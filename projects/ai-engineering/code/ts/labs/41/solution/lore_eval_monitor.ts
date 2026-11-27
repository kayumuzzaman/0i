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
    // 1. Check retrieval step
    if (
      trace.retrievedDocs.length === 0 ||
      trace.retrievedDocs[0].similarity < 0.7
    ) {
      return {
        rootCause: "RETRIEVAL_MISS",
        explanation:
          "Relevant document missing or retrieval similarity score below cutoff threshold (0.70).",
      };
    }

    // 2. Check context excision
    const topDoc = trace.retrievedDocs[0];
    const topDocSnippet = topDoc.text.slice(0, 30).toLowerCase();
    if (!trace.promptContext.toLowerCase().includes(topDocSnippet)) {
      return {
        rootCause: "CONTEXT_EXCISION",
        explanation:
          "Document was retrieved but lost or truncated during prompt context packing.",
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
    if (!this.metricHistory.has(name)) {
      this.metricHistory.set(name, []);
    }
    this.metricHistory.get(name)?.push(value);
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
    const delta = baselineMean - currentMean;
    const driftPercentage =
      baselineMean > 0 ? Math.abs(delta) / baselineMean : 0;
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
