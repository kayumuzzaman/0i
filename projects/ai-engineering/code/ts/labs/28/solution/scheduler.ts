import { createServer, type Server } from "node:http";

export interface InferenceRequest {
  id: string;
  promptTokens: number;
  maxNewTokens: number;
  arrivalTimestamp: number;
}

export type RequestPhase = "WAITING" | "PREFILL" | "DECODE" | "COMPLETED";

export interface ActiveRequest {
  request: InferenceRequest;
  phase: RequestPhase;
  tokensGenerated: number;
  firstTokenTimestamp?: number;
  completionTimestamp?: number;
  allocatedBlocks: number[];
}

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

  private freeBlocks: number[] = [];
  private queue: ActiveRequest[] = [];
  private completed: ActiveRequest[] = [];
  private totalTokensProcessed = 0;
  private firstStepTime = 0;
  private lastStepTime = 0;

  constructor(blockSize = 16, totalBlocks = 64, maxBatchTokens = 128) {
    this.blockSize = blockSize;
    this.totalBlocks = totalBlocks;
    this.maxBatchTokens = maxBatchTokens;
    for (let i = 0; i < totalBlocks; i++) {
      this.freeBlocks.push(i);
    }
  }

  addRequest(request: InferenceRequest): void {
    this.queue.push({
      request,
      phase: "WAITING",
      tokensGenerated: 0,
      allocatedBlocks: [],
    });
  }

  getFreeBlockCount(): number {
    return this.freeBlocks.length;
  }

  getBlockTable(requestId: string): number[] {
    const active = this.queue.find((r) => r.request.id === requestId);
    if (active) return [...active.allocatedBlocks];
    const comp = this.completed.find((r) => r.request.id === requestId);
    if (comp) return [...comp.allocatedBlocks];
    return [];
  }

  getRequestPhase(requestId: string): RequestPhase | undefined {
    const active = this.queue.find((r) => r.request.id === requestId);
    if (active) return active.phase;
    const comp = this.completed.find((r) => r.request.id === requestId);
    if (comp) return comp.phase;
    return undefined;
  }

  private completeIfDone(req: ActiveRequest, currentTime: number): boolean {
    if (req.tokensGenerated < req.request.maxNewTokens) return false;
    req.phase = "COMPLETED";
    req.completionTimestamp = currentTime;

    // Free physical blocks back to pool
    this.freeBlocks.push(...req.allocatedBlocks);
    req.allocatedBlocks = [];
    return true;
  }

  step(currentTime: number): IterationResult {
    if (this.firstStepTime === 0) this.firstStepTime = currentTime;
    this.lastStepTime = currentTime;

    let tokenBudget = this.maxBatchTokens;
    const scheduledDecodes: string[] = [];
    const scheduledPrefills: string[] = [];
    const completedThisStep: string[] = [];

    // 1. Prioritize decode requests
    const decodeRequests = this.queue.filter((r) => r.phase === "DECODE");
    for (const req of decodeRequests) {
      if (tokenBudget < 1) break;

      // The step reads the newest token, so the cache holds the prompt and every
      // token generated so far.
      const cachedTokens = req.request.promptTokens + req.tokensGenerated;
      const neededBlocks = Math.ceil(cachedTokens / this.blockSize);
      if (neededBlocks > req.allocatedBlocks.length) {
        const block = this.freeBlocks.shift();
        if (block === undefined) {
          // Out of memory, skip decoding this request in this step
          continue;
        }
        req.allocatedBlocks.push(block);
      }

      req.tokensGenerated += 1;
      tokenBudget -= 1;
      this.totalTokensProcessed += 1;
      scheduledDecodes.push(req.request.id);

      if (this.completeIfDone(req, currentTime)) {
        completedThisStep.push(req.request.id);
      }
    }

    // 2. Schedule prefill for waiting requests
    const waitingRequests = this.queue.filter((r) => r.phase === "WAITING");
    for (const req of waitingRequests) {
      const promptLen = req.request.promptTokens;
      const blocksNeeded = Math.ceil(promptLen / this.blockSize);

      if (promptLen <= tokenBudget && blocksNeeded <= this.freeBlocks.length) {
        tokenBudget -= promptLen;
        this.totalTokensProcessed += promptLen;

        for (let i = 0; i < blocksNeeded; i++) {
          const block = this.freeBlocks.shift();
          if (block === undefined) {
            throw new Error("Out of physical memory blocks (KV cache full)");
          }
          req.allocatedBlocks.push(block);
        }

        // The prefill gives the first of the new tokens.
        req.phase = "DECODE";
        req.tokensGenerated = 1;
        req.firstTokenTimestamp = currentTime;
        scheduledPrefills.push(req.request.id);
        if (this.completeIfDone(req, currentTime)) {
          completedThisStep.push(req.request.id);
        }
      }
    }

    // Move completed requests from queue to completed list
    this.completed.push(...this.queue.filter((r) => r.phase === "COMPLETED"));
    this.queue = this.queue.filter((r) => r.phase !== "COMPLETED");

    return {
      scheduledPrefills,
      scheduledDecodes,
      completed: completedThisStep,
    };
  }

  getCompletedRequests(): Array<{ id: string; ttft: number; tpot: number }> {
    return this.completed.map((r) => {
      const ttft =
        (r.firstTokenTimestamp ?? r.request.arrivalTimestamp) -
        r.request.arrivalTimestamp;
      // The first token comes out of the prefill and each decode step gives one more,
      // so N tokens have N - 1 gaps between them.
      const gaps = r.tokensGenerated - 1;
      let tpot = 0;
      if (gaps > 0 && r.completionTimestamp && r.firstTokenTimestamp) {
        tpot = (r.completionTimestamp - r.firstTokenTimestamp) / gaps;
      }
      return {
        id: r.request.id,
        ttft,
        tpot,
      };
    });
  }

  getEngineMetrics(): EngineMetrics {
    const finished = this.getCompletedRequests();
    if (finished.length === 0) {
      return {
        meanTtft: 0,
        meanTpot: 0,
        throughput: 0,
        activeRequests: this.queue.length,
        freeBlocks: this.freeBlocks.length,
      };
    }

    const meanTtft =
      finished.reduce((sum, r) => sum + r.ttft, 0) / finished.length;
    // A request with one token has no gap, so it has no TPOT to count.
    const tpots = finished.map((r) => r.tpot).filter((tpot) => tpot > 0);
    const meanTpot =
      tpots.reduce((sum, tpot) => sum + tpot, 0) / Math.max(1, tpots.length);
    const elapsedSec = Math.max(
      (this.lastStepTime - this.firstStepTime) / 1000,
      0.001,
    );
    const throughput = this.totalTokensProcessed / elapsedSec;

    return {
      meanTtft,
      meanTpot,
      throughput,
      activeRequests: this.queue.length,
      freeBlocks: this.freeBlocks.length,
    };
  }
}

export interface ServeResponse {
  completed: Array<{ id: string; ttft: number; tpot: number }>;
  metrics: EngineMetrics;
}

/**
 * A real local inference-server seam. It exposes an in-process dispatcher and a
 * loopback HTTP endpoint (127.0.0.1, ephemeral port) that serve requests through
 * the real batching scheduler. TTFT/TPOT/throughput are computed by the scheduler
 * from a virtual step clock — no canned strings and no GPU or hosted model.
 */
export class LocalInferenceServer {
  readonly scheduler: BatchedInferenceScheduler;
  private httpServer: Server | null = null;
  private boundPort = 0;

  constructor(blockSize = 16, totalBlocks = 64, maxBatchTokens = 128) {
    this.scheduler = new BatchedInferenceScheduler(
      blockSize,
      totalBlocks,
      maxBatchTokens,
    );
  }

  /** In-process dispatcher; deterministic and independent of wall-clock time. */
  handle(
    method: string,
    path: string,
    body?: unknown,
  ): { status: number; body: unknown } {
    if (method === "GET" && path === "/health") {
      return { status: 200, body: { status: "ok" } };
    }
    if (method === "POST" && path === "/generate") {
      const requests = (body as { requests: InferenceRequest[] }).requests;
      if (!Array.isArray(requests)) {
        return { status: 400, body: { error: "requests must be an array" } };
      }
      for (const r of requests) this.scheduler.addRequest(r);
      // Virtual clock: first token is served at t=100ms, one step per 10ms.
      let t = 100;
      for (let steps = 0; steps < 1000; steps++) {
        const res = this.scheduler.step(t);
        if (
          res.scheduledPrefills.length === 0 &&
          res.scheduledDecodes.length === 0 &&
          res.completed.length === 0
        ) {
          break;
        }
        t += 10;
      }
      const response: ServeResponse = {
        completed: this.scheduler.getCompletedRequests(),
        metrics: this.scheduler.getEngineMetrics(),
      };
      return { status: 200, body: response };
    }
    return { status: 404, body: { error: "not found" } };
  }

  /** Start the loopback HTTP listener; returns the ephemeral port. */
  async listen(): Promise<number> {
    this.httpServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        let body: unknown;
        try {
          body = chunks.length
            ? JSON.parse(Buffer.concat(chunks).toString())
            : undefined;
        } catch {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid JSON" }));
          return;
        }
        const out = this.handle(
          req.method ?? "GET",
          (req.url ?? "/").split("?")[0] ?? "/",
          body,
        );
        res.writeHead(out.status, { "content-type": "application/json" });
        res.end(JSON.stringify(out.body));
      });
    });
    await new Promise<void>((resolve) =>
      this.httpServer?.listen(0, "127.0.0.1", resolve),
    );
    const addr = this.httpServer.address();
    this.boundPort = typeof addr === "object" && addr ? addr.port : 0;
    return this.boundPort;
  }

  async close(): Promise<void> {
    if (!this.httpServer) return;
    await new Promise<void>((resolve, reject) =>
      this.httpServer?.close((err) => (err ? reject(err) : resolve())),
    );
    this.httpServer = null;
  }

  get portNumber(): number {
    return this.boundPort;
  }
}
