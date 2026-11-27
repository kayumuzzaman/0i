/**
 * Exercise 34.3 Solution: Resumable Bulk Batch Job Scheduler
 */

export interface BulkRecord {
  id: string;
  prompt: string;
  tokens: number;
}

export interface BatchResultItem {
  id: string;
  output: string;
  costUsd: number;
  retries: number;
  status: "COMPLETED" | "FAILED";
}

export interface BatchCheckpoint {
  completedIds: string[];
  failedIds: string[];
  totalCostUsd: number;
  tokensProcessed: number;
}

export class BatchScheduler {
  constructor(
    public readonly costPerToken: number = 0.000001,
    public readonly maxRetries: number = 2,
    public readonly batchTierDiscount: number = 0.5, // 50% discount for batch tier
  ) {}

  processBatch(
    records: BulkRecord[],
    simulateErrors?: Record<string, number>, // id -> count of transient errors before success
    existingCheckpoint?: BatchCheckpoint,
  ): { results: BatchResultItem[]; checkpoint: BatchCheckpoint } {
    const completedSet = new Set(existingCheckpoint?.completedIds || []);
    const failedSet = new Set(existingCheckpoint?.failedIds || []);
    let totalCost = existingCheckpoint?.totalCostUsd || 0;
    let tokensProcessed = existingCheckpoint?.tokensProcessed || 0;

    const results: BatchResultItem[] = [];

    for (const rec of records) {
      if (completedSet.has(rec.id)) {
        continue; // Skip already completed items upon resumption
      }

      let attempts = 0;
      let succeeded = false;
      const errorQuota = simulateErrors?.[rec.id] || 0;

      while (attempts <= this.maxRetries) {
        if (attempts < errorQuota) {
          attempts++;
        } else {
          succeeded = true;
          break;
        }
      }

      const effectiveCost =
        rec.tokens * this.costPerToken * this.batchTierDiscount;

      if (succeeded) {
        completedSet.add(rec.id);
        totalCost += effectiveCost;
        tokensProcessed += rec.tokens;
        results.push({
          id: rec.id,
          output: `Processed: ${rec.id}`,
          costUsd: effectiveCost,
          retries: attempts,
          status: "COMPLETED",
        });
      } else {
        failedSet.add(rec.id);
        results.push({
          id: rec.id,
          output: `Failed after ${attempts} attempts`,
          costUsd: 0,
          retries: attempts,
          status: "FAILED",
        });
      }
    }

    return {
      results,
      checkpoint: {
        completedIds: Array.from(completedSet),
        failedIds: Array.from(failedSet),
        totalCostUsd: totalCost,
        tokensProcessed,
      },
    };
  }
}
