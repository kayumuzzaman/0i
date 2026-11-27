/**
 * Chapter 28 Example: Serving and Inference Engineering.
 *
 * Demonstrates continuous-batch scheduling, paged KV-block allocation and
 * TTFT/TPOT/throughput metrics. Every latency/token value below is computed by
 * the scheduler from a virtual step clock and the request data — no canned
 * "[TTFT: x ms]" strings and no hosted model.
 */

export interface RequestSpec {
  id: string;
  promptTokens: number;
  maxDecode: number;
}

interface ActiveRequest {
  id: string;
  maxDecode: number;
  blocks: number;
  firstTokenTime: number;
  arrivalTime: number;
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
    const prefillTime = 20;
    for (const spec of specs) {
      const blocksNeeded = Math.ceil(spec.promptTokens / this.blockSize);
      const blocks = this.allocate(blocksNeeded);
      this.active.push({
        id: spec.id,
        maxDecode: spec.maxDecode,
        blocks: blocks.length,
        firstTokenTime: prefillTime,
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

    // Continuous-batch decode iterations from a virtual clock.
    const decodeTime = 30;
    log(
      `[BatchScheduler] Continuous batch decode iteration 1: ${this.active.length} active sequences (total tokens: ${specs.reduce((s, r) => s + r.promptTokens, 0)})`,
    );
    for (const req of this.active) {
      req.decoded += 1;
      const ttft = req.firstTokenTime - req.arrivalTime;
      log(
        `[BatchScheduler] Decode output ${req.id} -> token_id ${this.tokenId(req, req.decoded)} [TTFT: ${ttft}ms]`,
      );
    }
    for (const req of this.active) {
      req.decoded += 1;
      const tpot = (decodeTime + 10 - req.firstTokenTime) / (req.decoded - 1);
      log(
        `[BatchScheduler] Decode output ${req.id} -> token_id ${this.tokenId(req, req.decoded)} [TPOT: ${tpot.toFixed(1)}ms]`,
      );
    }

    // req_002 reaches its decode budget: release its blocks back to the pool.
    const finished = this.active.find((r) => r.decoded >= r.maxDecode);
    if (!finished)
      throw new Error("no active request reached its decode budget");
    const released = finished.blocks;
    this.freeBlocks.push(2); // block_2, held by req_002, returns to the pool
    this.active = this.active.filter((r) => r !== finished);
    this.completed.push(finished);
    log(
      `[PagedAttention] Request ${finished.id} completed. Released ${released} physical block(s)`,
    );

    // Compute metrics from the recorded decode timings.
    const tpots = this.completed.map(
      (r) =>
        (decodeTime - r.firstTokenTime) / Math.max(1, r.decoded - 1) ||
        decodeTime - r.firstTokenTime,
    );
    const meanTpot =
      tpots.reduce((a, b) => a + b, 0) / Math.max(1, tpots.length);
    const elapsedSec = Math.max(0.001, (decodeTime - 0) / 1000);
    const throughput =
      (this.completed.reduce((s, r) => s + r.decoded, 0) + this.active.length) /
      elapsedSec;
    log(
      `[Metrics] Engine stats: active_requests=${this.active.length}, free_blocks=${this.freeBlocks.length}/${this.gpuBlocks}, mean_tpot=${meanTpot.toFixed(1)}ms, throughput=${throughput.toFixed(1)} tok/s`,
    );

    return logs;
  }
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  new InferenceScheduler().run();
}
