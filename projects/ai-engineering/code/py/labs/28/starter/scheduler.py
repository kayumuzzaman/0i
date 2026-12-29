"""Lab 28: Batched Inference Scheduler Starter (Python)."""

from __future__ import annotations

from typing import Any, Literal

RequestPhase = Literal["WAITING", "PREFILL", "DECODE", "COMPLETED"]


class BatchedInferenceScheduler:
    def __init__(
        self,
        block_size: int = 16,
        total_blocks: int = 64,
        max_batch_tokens: int = 128,
    ) -> None:
        self.block_size = block_size
        self.total_blocks = total_blocks
        self.max_batch_tokens = max_batch_tokens

    def add_request(self, request: dict[str, Any]) -> None:
        # Checkpoint 1: Ingest request into scheduler queue
        pass

    addRequest = add_request

    def get_free_block_count(self) -> int:
        # Checkpoint 2: Return count of currently unallocated physical blocks
        return 0

    getFreeBlockCount = get_free_block_count

    def get_block_table(self, request_id: str) -> list[int]:
        # Checkpoint 2: Return logical-to-physical block table for request
        return []

    getBlockTable = get_block_table

    def get_request_phase(self, request_id: str) -> RequestPhase | None:
        # Checkpoint 1: Return current lifecycle phase of request
        return None

    getRequestPhase = get_request_phase

    def step(self, current_time: int) -> dict[str, list[str]]:
        # Checkpoints 1 & 2: Execute single continuous batching step (prefill + decode)
        return {
            "scheduledPrefills": [],
            "scheduledDecodes": [],
            "completed": [],
        }

    def get_completed_requests(self) -> list[dict[str, Any]]:
        # Checkpoint 3: Return completed request performance records.
        # The prefill gives the first of the new tokens, so N new tokens have N - 1 gaps for TPOT.
        return []

    getCompletedRequests = get_completed_requests

    def get_engine_metrics(self) -> dict[str, Any]:
        # Checkpoint 3: Compute aggregate engine TTFT, TPOT, and token throughput
        return {
            "meanTtft": 0.0,
            "meanTpot": 0.0,
            "throughput": 0.0,
            "activeRequests": 0,
            "freeBlocks": 0,
        }

    getEngineMetrics = get_engine_metrics


# TODO: implement a real local inference-server seam (loopback HTTP + in-process dispatcher).
class LocalInferenceServer:
    def __init__(
        self, block_size: int = 16, total_blocks: int = 64, max_batch_tokens: int = 128
    ) -> None:
        self.scheduler = BatchedInferenceScheduler(block_size, total_blocks, max_batch_tokens)
        self._bound_port = 0

    def handle(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        return {"status": 404, "body": {"error": "not implemented"}}

    def listen(self) -> int:
        return 0

    def close(self) -> None:
        pass

    @property
    def port_number(self) -> int:
        return self._bound_port
