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

export interface Backoff {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export class BatchScheduler {
  constructor(
    public readonly costPerToken: number = 0.000001,
    public readonly maxRetries: number = 2,
    public readonly batchTierDiscount: number = 0.5, // 50% discount for batch tier
    private readonly backoff: Backoff = {},
  ) {}

  /** Exponential backoff with full jitter: random up to base * 2^retry, capped. */
  private async wait(retry: number): Promise<void> {
    const {
      sleep = (ms: number) =>
        new Promise<void>((resolve) => setTimeout(resolve, ms)),
      random = Math.random,
      baseDelayMs = 500,
      maxDelayMs = 30_000,
    } = this.backoff;
    await sleep(random() * Math.min(maxDelayMs, baseDelayMs * 2 ** retry));
  }

  async processBatch(
    records: BulkRecord[],
    simulateErrors?: Record<string, number>, // id -> count of transient errors before success
    existingCheckpoint?: BatchCheckpoint,
    saveCheckpoint?: (checkpoint: BatchCheckpoint) => void | Promise<void>,
  ): Promise<{ results: BatchResultItem[]; checkpoint: BatchCheckpoint }> {
    const completedSet = new Set(existingCheckpoint?.completedIds || []);
    const failedSet = new Set(existingCheckpoint?.failedIds || []);
    let totalCost = existingCheckpoint?.totalCostUsd || 0;
    let tokensProcessed = existingCheckpoint?.tokensProcessed || 0;

    const checkpoint = (): BatchCheckpoint => ({
      completedIds: Array.from(completedSet),
      failedIds: Array.from(failedSet),
      totalCostUsd: totalCost,
      tokensProcessed,
    });

    const results: BatchResultItem[] = [];

    for (const rec of records) {
      if (completedSet.has(rec.id)) {
        continue; // Skip already completed items upon resumption
      }

      let retries = 0;
      let succeeded = false;
      const errorQuota = simulateErrors?.[rec.id] || 0; // simulated 429s

      while (true) {
        if (retries >= errorQuota) {
          succeeded = true;
          break;
        }
        if (retries >= this.maxRetries) break;
        await this.wait(retries);
        retries++;
      }

      const effectiveCost =
        rec.tokens * this.costPerToken * this.batchTierDiscount;

      if (succeeded) {
        completedSet.add(rec.id);
        failedSet.delete(rec.id); // it may have failed in an earlier run
        totalCost += effectiveCost;
        tokensProcessed += rec.tokens;
        results.push({
          id: rec.id,
          output: `Processed: ${rec.id}`,
          costUsd: effectiveCost,
          retries,
          status: "COMPLETED",
        });
      } else {
        failedSet.add(rec.id);
        results.push({
          id: rec.id,
          output: `Failed after ${retries + 1} attempts`,
          costUsd: 0,
          retries,
          status: "FAILED",
        });
      }

      // Save now, not at the end: a crash then costs at most the record in hand.
      await saveCheckpoint?.(checkpoint());
    }

    return { results, checkpoint: checkpoint() };
  }
}
