/**
 * Exercise 35.3 Starter: Shadow Model Comparator for Live Production Traffic
 */

export interface ShadowQuery {
  requestId: string;
  prompt: string;
  baselineResponse: string;
  baselineLatencyMs: number;
  baselineCostUsd: number;
  candidateResponse: string;
  candidateLatencyMs: number;
  candidateCostUsd: number;
}

export interface ShadowComparison {
  requestId: string;
  latencyDeltaMs: number;
  costDeltaUsd: number;
  wordSimilarity: number;
  isAgreement: boolean;
}

export interface AggregateShadowMetrics {
  totalShadowed: number;
  meanLatencyDeltaMs: number;
  netCostSavingsUsd: number;
  agreementRate: number;
}

export function computeWordJaccard(_s1: string, _s2: string): number {
  // TODO: Compute word-level Jaccard similarity between two response strings
  return 0;
}

export class ShadowComparator {
  constructor(public readonly agreementThreshold: number = 0.6) {}

  compare(_query: ShadowQuery): ShadowComparison {
    // TODO: Compare candidate vs baseline latency, cost delta, and similarity
    return {
      requestId: "",
      latencyDeltaMs: 0,
      costDeltaUsd: 0,
      wordSimilarity: 0,
      isAgreement: false,
    };
  }

  getAggregateMetrics(): AggregateShadowMetrics {
    // TODO: Aggregate mean latency delta, net cost savings, and agreement rate
    return {
      totalShadowed: 0,
      meanLatencyDeltaMs: 0,
      netCostSavingsUsd: 0,
      agreementRate: 0,
    };
  }
}
