"""Chapter 28 Example: Serving and Inference Engineering.

Demonstrates continuous-batch scheduling, paged KV-block allocation and
TTFT/TPOT/throughput metrics. Blocks are computed from the request data. The
clock is two fixed numbers, so the metrics show the formulas; they measure
nothing, and no model runs.
"""

from __future__ import annotations

from dataclasses import dataclass

# The virtual clock: assumptions, not measurements.
PREFILL_END_MS = 20
DECODE_STEP_MS = 10


@dataclass
class RequestSpec:
    id: str
    prompt_tokens: int
    max_decode: int


@dataclass
class ActiveRequest:
    id: str
    max_decode: int
    prompt_tokens: int
    blocks: list[int]
    first_token_time: int
    arrival_time: int
    # Tokens sent so far, the first one (from the prefill) included.
    decoded: int = 0


class InferenceScheduler:
    def __init__(self, block_size: int = 16, gpu_blocks: int = 64) -> None:
        self.block_size = block_size
        self.gpu_blocks = gpu_blocks
        self.free_blocks: list[int] = list(range(gpu_blocks))
        self.active: list[ActiveRequest] = []
        self.completed: list[ActiveRequest] = []

    def allocate(self, count: int) -> list[int]:
        return [self.free_blocks.pop(0) for _ in range(count)]

    @staticmethod
    def token_id(request: ActiveRequest, step: int) -> int:
        h = 0
        for ch in request.id:
            h = (h * 31 + ord(ch)) & 0xFFFFFFFF
        return (h + step * 7919) % 100000

    @staticmethod
    def tpot(request: ActiveRequest, last_token_time: int) -> float:
        """Average gap between two tokens of one reply: n tokens have n - 1 gaps."""
        gaps = max(1, request.decoded - 1)
        return (last_token_time - request.first_token_time) / gaps

    def run(self) -> list[str]:
        logs: list[str] = []

        def log(msg: str) -> None:
            logs.append(msg)
            print(msg)

        log(f"[InferenceEngine] Initialized engine (block_size: {self.block_size} tokens, gpu_blocks: {self.gpu_blocks})")

        specs = [
            RequestSpec("req_001", 32, 4),
            RequestSpec("req_002", 16, 2),
        ]
        for spec in specs:
            blocks = self.allocate((spec.prompt_tokens + self.block_size - 1) // self.block_size)
            self.active.append(
                ActiveRequest(spec.id, spec.max_decode, spec.prompt_tokens, blocks, PREFILL_END_MS, 0)
            )
            log(f"[BatchScheduler] Ingesting Request {spec.id} (prompt: {spec.prompt_tokens} tokens, max_decode: {spec.max_decode})")
            plural = "" if len(blocks) == 1 else "s"
            log(f"[PagedAttention] Allocated {len(blocks)} physical block{plural} [{', '.join(f'block_{b}' for b in blocks)}] for {spec.id} (prefill phase)")

        # The prefill also produces the first token of each reply.
        for req in self.active:
            req.decoded += 1
            ttft = req.first_token_time - req.arrival_time
            log(f"[BatchScheduler] Prefill output {req.id} -> token_id {self.token_id(req, req.decoded)} [TTFT: {ttft}ms]")

        # One decode step later, each active sequence gets its next token.
        now = PREFILL_END_MS + DECODE_STEP_MS
        log(f"[BatchScheduler] Continuous batch decode iteration 1: {len(self.active)} active sequences (prompt tokens: {sum(s.prompt_tokens for s in specs)})")
        for req in self.active:
            # The step reads the newest token, so the cache now holds the prompt and every token
            # so far. When that no longer fits, the request takes one more block.
            cached_tokens = req.prompt_tokens + req.decoded
            if cached_tokens > len(req.blocks) * self.block_size:
                req.blocks += self.allocate(1)
                log(f"[PagedAttention] Allocated 1 physical block [block_{req.blocks[-1]}] for {req.id} (decode phase)")
            req.decoded += 1
            log(f"[BatchScheduler] Decode output {req.id} -> token_id {self.token_id(req, req.decoded)} [TPOT: {self.tpot(req, now):.1f}ms]")

        finished = next(r for r in self.active if r.decoded >= r.max_decode)
        released = len(finished.blocks)
        self.free_blocks += finished.blocks
        self.active = [r for r in self.active if r is not finished]
        self.completed.append(finished)
        log(f"[PagedAttention] Request {finished.id} completed. Released {released} physical block(s)")

        # Mean TPOT of the finished requests, and the tokens of all requests per second.
        tpots = [self.tpot(r, now) for r in self.completed]
        mean_tpot = sum(tpots) / max(1, len(tpots))
        tokens = sum(r.decoded for r in [*self.completed, *self.active])
        throughput = tokens / (now / 1000)
        log(f"[Metrics] Engine stats: active_requests={len(self.active)}, free_blocks={len(self.free_blocks)}/{self.gpu_blocks}, mean_tpot={mean_tpot:.1f}ms, throughput={throughput:.1f} tok/s")

        return logs


def main() -> None:
    InferenceScheduler().run()


if __name__ == "__main__":
    main()
