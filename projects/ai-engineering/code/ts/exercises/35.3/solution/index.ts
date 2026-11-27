/**
 * Exercise 35.3 Solution: Shadow Model Comparator for Live Production Traffic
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

export function computeWordJaccard(s1: string, s2: string): number {
  const words1 = new Set(s1.toLowerCase().match(/\w+/g) || []);
  const words2 = new Set(s2.toLowerCase().match(/\w+/g) || []);

  if (words1.size === 0 && words2.size === 0) return 1.0;
  if (words1.size === 0 || words2.size === 0) return 0.0;

  let intersection = 0;
  for (const w of words1) {
    if (words2.has(w)) intersection++;
  }

  const union = new Set([...words1, ...words2]).size;
  return intersection / union;
}

export class ShadowComparator {
  private comparisons: ShadowComparison[] = [];

  constructor(public readonly agreementThreshold: number = 0.6) {}

  compare(query: ShadowQuery): ShadowComparison {
    const latencyDelta = query.candidateLatencyMs - query.baselineLatencyMs;
    const costDelta = query.candidateCostUsd - query.baselineCostUsd;
    const similarity = computeWordJaccard(
      query.baselineResponse,
      query.candidateResponse,
    );
    const isAgreement = similarity >= this.agreementThreshold;

    const record: ShadowComparison = {
      requestId: query.requestId,
      latencyDeltaMs: latencyDelta,
      costDeltaUsd: costDelta,
      wordSimilarity: similarity,
      isAgreement,
    };

    this.comparisons.push(record);
    return record;
  }

  getAggregateMetrics(): AggregateShadowMetrics {
    const total = this.comparisons.length;
    if (total === 0) {
      return {
        totalShadowed: 0,
        meanLatencyDeltaMs: 0,
        netCostSavingsUsd: 0,
        agreementRate: 0,
      };
    }

    const totalLatencyDelta = this.comparisons.reduce(
      (acc, c) => acc + c.latencyDeltaMs,
      0,
    );
    // Net cost savings is -(candidateCost - baselineCost) = baselineCost - candidateCost
    const totalCostDelta = this.comparisons.reduce(
      (acc, c) => acc + c.costDeltaUsd,
      0,
    );
    const agreementCount = this.comparisons.filter((c) => c.isAgreement).length;

    return {
      totalShadowed: total,
      meanLatencyDeltaMs: totalLatencyDelta / total,
      netCostSavingsUsd: -totalCostDelta,
      agreementRate: agreementCount / total,
    };
  }
}
