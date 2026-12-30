/**
 * Exercise 34.3 Starter: Resumable Bulk Batch Job Scheduler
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
    public readonly batchTierDiscount: number = 0.5,
    readonly backoff: Backoff = {},
  ) {}

  async processBatch(
    _records: BulkRecord[],
    _simulateErrors?: Record<string, number>,
    _existingCheckpoint?: BatchCheckpoint,
    _saveCheckpoint?: (checkpoint: BatchCheckpoint) => void | Promise<void>,
  ): Promise<{ results: BatchResultItem[]; checkpoint: BatchCheckpoint }> {
    // TODO: Process records with retries, skip completed records from checkpoint,
    // track cost. Before retry n (from 0) await
    // sleep(random() * min(maxDelayMs, baseDelayMs * 2 ** n)).
    // After each record, await saveCheckpoint with the checkpoint so far.
    return {
      results: [],
      checkpoint: {
        completedIds: [],
        failedIds: [],
        totalCostUsd: 0,
        tokensProcessed: 0,
      },
    };
  }
}
