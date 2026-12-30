export interface InferenceRequest {
  id: string;
  promptTokens: number;
  maxNewTokens: number;
  arrivalTimestamp: number;
}

export type RequestPhase = "WAITING" | "PREFILL" | "DECODE" | "COMPLETED";

export interface IterationResult {
  scheduledPrefills: string[];
  scheduledDecodes: string[];
  completed: string[];
}

export interface EngineMetrics {
  meanTtft: number;
  meanTpot: number;
  throughput: number;
  activeRequests: number;
  freeBlocks: number;
}

export class BatchedInferenceScheduler {
  readonly blockSize: number;
  readonly totalBlocks: number;
  readonly maxBatchTokens: number;

  constructor(blockSize = 16, totalBlocks = 64, maxBatchTokens = 128) {
    this.blockSize = blockSize;
    this.totalBlocks = totalBlocks;
    this.maxBatchTokens = maxBatchTokens;
  }

  addRequest(_request: InferenceRequest): void {
    // Checkpoint 1: Ingest request into scheduler queue
  }

  getFreeBlockCount(): number {
    // Checkpoint 2: Return count of currently unallocated physical blocks
    return 0;
  }

  getBlockTable(_requestId: string): number[] {
    // Checkpoint 2: Return logical-to-physical block table for request
    return [];
  }

  getRequestPhase(_requestId: string): RequestPhase | undefined {
    // Checkpoint 1: Return current lifecycle phase of request
    return undefined;
  }

  step(_currentTime: number): IterationResult {
    // Checkpoints 1 & 2: Execute single continuous batching step (prefill + decode)
    return {
      scheduledPrefills: [],
      scheduledDecodes: [],
      completed: [],
    };
  }

  getCompletedRequests(): Array<{ id: string; ttft: number; tpot: number }> {
    // Checkpoint 3: Return completed request performance records.
    // The prefill gives the first of the new tokens, so N new tokens have N - 1 gaps for TPOT.
    return [];
  }

  getEngineMetrics(): EngineMetrics {
    // Checkpoint 3: Compute aggregate engine TTFT, TPOT, and token throughput
    return {
      meanTtft: 0,
      meanTpot: 0,
      throughput: 0,
      activeRequests: 0,
      freeBlocks: 0,
    };
  }
}

export interface ServeResponse {
  completed: Array<{ id: string; ttft: number; tpot: number }>;
  metrics: EngineMetrics;
}

// TODO: implement a real local inference-server seam (loopback HTTP + in-process dispatcher).
export class LocalInferenceServer {
  readonly scheduler: BatchedInferenceScheduler;
  constructor(blockSize = 16, totalBlocks = 64, maxBatchTokens = 128) {
    this.scheduler = new BatchedInferenceScheduler(
      blockSize,
      totalBlocks,
      maxBatchTokens,
    );
  }
  handle(
    _method: string,
    _path: string,
    _body?: unknown,
  ): { status: number; body: unknown } {
    return { status: 404, body: { error: "not implemented" } };
  }
  async listen(): Promise<number> {
    return 0;
  }
  async close(): Promise<void> {}
  get portNumber(): number {
    return 0;
  }
}
