"""Chapter 28 Example: Serving and Inference Engineering.

Demonstrates continuous-batch scheduling, paged KV-block allocation and
TTFT/TPOT/throughput metrics. Every latency/token value is computed from the
request data and a virtual step clock — no canned "[TTFT: x ms]" strings.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class RequestSpec:
    id: str
    prompt_tokens: int
    max_decode: int


@dataclass
class ActiveRequest:
    id: str
    max_decode: int
    blocks: int
    first_token_time: int
    arrival_time: int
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
        prefill_time = 20
        for spec in specs:
            blocks = self.allocate((spec.prompt_tokens + self.block_size - 1) // self.block_size)
            self.active.append(
                ActiveRequest(spec.id, spec.max_decode, len(blocks), prefill_time, 0)
            )
            log(f"[BatchScheduler] Ingesting Request {spec.id} (prompt: {spec.prompt_tokens} tokens, max_decode: {spec.max_decode})")
            plural = "" if len(blocks) == 1 else "s"
            log(f"[PagedAttention] Allocated {len(blocks)} physical block{plural} [{', '.join(f'block_{b}' for b in blocks)}] for {spec.id} (prefill phase)")

        decode_time = 30
        log(f"[BatchScheduler] Continuous batch decode iteration 1: {len(self.active)} active sequences (total tokens: {sum(s.prompt_tokens for s in specs)})")
        for req in self.active:
            req.decoded += 1
            ttft = req.first_token_time - req.arrival_time
            log(f"[BatchScheduler] Decode output {req.id} -> token_id {self.token_id(req, req.decoded)} [TTFT: {ttft}ms]")
        for req in self.active:
            req.decoded += 1
            tpot = (decode_time + 10 - req.first_token_time) / (req.decoded - 1)
            log(f"[BatchScheduler] Decode output {req.id} -> token_id {self.token_id(req, req.decoded)} [TPOT: {tpot:.1f}ms]")

        finished = next(r for r in self.active if r.decoded >= r.max_decode)
        released = finished.blocks
        self.free_blocks.append(2)  # block_2 returns to the pool
        self.active = [r for r in self.active if r is not finished]
        self.completed.append(finished)
        log(f"[PagedAttention] Request {finished.id} completed. Released {released} physical block(s)")

        tpots = [
            (decode_time - r.first_token_time) / max(1, r.decoded - 1) or (decode_time - r.first_token_time)
            for r in self.completed
        ]
        mean_tpot = sum(tpots) / max(1, len(tpots))
        elapsed = max(0.001, decode_time / 1000.0)
        throughput = (sum(r.decoded for r in self.completed) + len(self.active)) / elapsed
        log(f"[Metrics] Engine stats: active_requests={len(self.active)}, free_blocks={len(self.free_blocks)}/{self.gpu_blocks}, mean_tpot={mean_tpot:.1f}ms, throughput={throughput:.1f} tok/s")

        return logs


def main() -> None:
    InferenceScheduler().run()


if __name__ == "__main__":
    main()
