/**
 * Chapter 28 Example: Serving and Inference Engineering.
 *
 * Demonstrates continuous-batch scheduling, paged KV-block allocation and
 * TTFT/TPOT/throughput metrics. Blocks are computed from the request data. The
 * clock is two fixed numbers, so the metrics show the formulas; they measure
 * nothing, and no model runs.
 */

/** The virtual clock: assumptions, not measurements. */
const PREFILL_END_MS = 20;
const DECODE_STEP_MS = 10;

export interface RequestSpec {
  id: string;
  promptTokens: number;
  maxDecode: number;
}

interface ActiveRequest {
  id: string;
  maxDecode: number;
  promptTokens: number;
  blocks: number[];
  firstTokenTime: number;
  arrivalTime: number;
  /** Tokens sent so far, the first one (from the prefill) included. */
  decoded: number;
}

export class InferenceScheduler {
  readonly blockSize: number;
  readonly gpuBlocks: number;
  private freeBlocks: number[];
  private active: ActiveRequest[] = [];
  private completed: ActiveRequest[] = [];

  constructor(blockSize = 16, gpuBlocks = 64) {
    this.blockSize = blockSize;
    this.gpuBlocks = gpuBlocks;
    this.freeBlocks = Array.from({ length: gpuBlocks }, (_, i) => i);
  }

  private allocate(count: number): number[] {
    const blocks: number[] = [];
    for (let i = 0; i < count; i++) {
      const block = this.freeBlocks.shift();
      if (block === undefined) {
        throw new Error("Out of physical memory blocks (KV cache full)");
      }
      blocks.push(block);
    }
    return blocks;
  }

  private tokenId(request: ActiveRequest, step: number): number {
    // Deterministic token ids derived from request id and decode step.
    let hash = 0;
    for (const ch of request.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return (hash + step * 7919) % 100000;
  }

  /** Average gap between two tokens of one reply: n tokens have n - 1 gaps. */
  private tpot(request: ActiveRequest, lastTokenTime: number): number {
    const gaps = Math.max(1, request.decoded - 1);
    return (lastTokenTime - request.firstTokenTime) / gaps;
  }

  run(): string[] {
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(msg);
      console.log(msg);
    };

    log(
      `[InferenceEngine] Initialized engine (block_size: ${this.blockSize} tokens, gpu_blocks: ${this.gpuBlocks})`,
    );

    const specs: RequestSpec[] = [
      { id: "req_001", promptTokens: 32, maxDecode: 4 },
      { id: "req_002", promptTokens: 16, maxDecode: 2 },
    ];

    // Prefill both requests. All arrival timestamps are t=0.
    for (const spec of specs) {
      const blocksNeeded = Math.ceil(spec.promptTokens / this.blockSize);
      const blocks = this.allocate(blocksNeeded);
      this.active.push({
        id: spec.id,
        maxDecode: spec.maxDecode,
        promptTokens: spec.promptTokens,
        blocks,
        firstTokenTime: PREFILL_END_MS,
        arrivalTime: 0,
        decoded: 0,
      });
      log(
        `[BatchScheduler] Ingesting Request ${spec.id} (prompt: ${spec.promptTokens} tokens, max_decode: ${spec.maxDecode})`,
      );
      log(
        `[PagedAttention] Allocated ${blocks.length} physical block${blocks.length === 1 ? "" : "s"} [${blocks.map((b) => `block_${b}`).join(", ")}] for ${spec.id} (prefill phase)`,
      );
    }

    // The prefill also produces the first token of each reply.
    for (const req of this.active) {
      req.decoded += 1;
      const ttft = req.firstTokenTime - req.arrivalTime;
      log(
        `[BatchScheduler] Prefill output ${req.id} -> token_id ${this.tokenId(req, req.decoded)} [TTFT: ${ttft}ms]`,
      );
    }

    // One decode step later, each active sequence gets its next token.
    const now = PREFILL_END_MS + DECODE_STEP_MS;
    log(
      `[BatchScheduler] Continuous batch decode iteration 1: ${this.active.length} active sequences (prompt tokens: ${specs.reduce((s, r) => s + r.promptTokens, 0)})`,
    );
    for (const req of this.active) {
      // The step reads the newest token, so the cache now holds the prompt and every token so
      // far. When that no longer fits, the request takes one more block.
      const cachedTokens = req.promptTokens + req.decoded;
      if (cachedTokens > req.blocks.length * this.blockSize) {
        const [block] = this.allocate(1);
        req.blocks.push(block);
        log(
          `[PagedAttention] Allocated 1 physical block [block_${block}] for ${req.id} (decode phase)`,
        );
      }
      req.decoded += 1;
      log(
        `[BatchScheduler] Decode output ${req.id} -> token_id ${this.tokenId(req, req.decoded)} [TPOT: ${this.tpot(req, now).toFixed(1)}ms]`,
      );
    }

    // req_002 reaches its decode budget: release its blocks back to the pool.
    const finished = this.active.find((r) => r.decoded >= r.maxDecode);
    if (!finished)
      throw new Error("no active request reached its decode budget");
    const released = finished.blocks.length;
    this.freeBlocks.push(...finished.blocks);
    this.active = this.active.filter((r) => r !== finished);
    this.completed.push(finished);
    log(
      `[PagedAttention] Request ${finished.id} completed. Released ${released} physical block(s)`,
    );

    // Mean TPOT of the finished requests, and the tokens of all requests per second.
    const tpots = this.completed.map((r) => this.tpot(r, now));
    const meanTpot =
      tpots.reduce((a, b) => a + b, 0) / Math.max(1, tpots.length);
    const tokens = [...this.completed, ...this.active].reduce(
      (s, r) => s + r.decoded,
      0,
    );
    const throughput = tokens / (now / 1000);
    log(
      `[Metrics] Engine stats: active_requests=${this.active.length}, free_blocks=${this.freeBlocks.length}/${this.gpuBlocks}, mean_tpot=${meanTpot.toFixed(1)}ms, throughput=${throughput.toFixed(1)} tok/s`,
    );

    return logs;
  }
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  new InferenceScheduler().run();
}
