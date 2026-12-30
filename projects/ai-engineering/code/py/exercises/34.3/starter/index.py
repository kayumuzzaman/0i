"""Exercise 34.3 Starter: Resumable Bulk Batch Job Scheduler."""

from __future__ import annotations

import random
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal


@dataclass
class BulkRecord:
    id: str
    prompt: str
    tokens: int


@dataclass
class BatchResultItem:
    id: str
    output: str
    cost_usd: float
    retries: int
    status: Literal["COMPLETED", "FAILED"]


@dataclass
class BatchCheckpoint:
    completed_ids: list[str] = field(default_factory=list[str])
    failed_ids: list[str] = field(default_factory=list[str])
    total_cost_usd: float = 0.0
    tokens_processed: int = 0


@dataclass
class BatchExecutionResult:
    results: list[BatchResultItem]
    checkpoint: BatchCheckpoint


class BatchScheduler:
    def __init__(
        self,
        cost_per_token: float = 0.000001,
        max_retries: int = 2,
        batch_tier_discount: float = 0.5,
        *,
        sleep: Callable[[float], None] = time.sleep,  # takes seconds
        random_fn: Callable[[], float] = random.random,
        base_delay_ms: float = 500,
        max_delay_ms: float = 30_000,
    ) -> None:
        self.cost_per_token = cost_per_token
        self.max_retries = max_retries
        self.batch_tier_discount = batch_tier_discount
        self.sleep = sleep
        self.random_fn = random_fn
        self.base_delay_ms = base_delay_ms
        self.max_delay_ms = max_delay_ms

    def process_batch(
        self,
        records: list[BulkRecord],
        simulate_errors: dict[str, int] | None = None,
        existing_checkpoint: BatchCheckpoint | None = None,
        save_checkpoint: Callable[[BatchCheckpoint], None] | None = None,
    ) -> BatchExecutionResult:
        # TODO: Process records with retries, skip completed records from checkpoint,
        # track cost. Before retry n (from 0) call
        # self.sleep(self.random_fn() * min(max_delay_ms, base_delay_ms * 2**n) / 1000).
        # After each record, pass the checkpoint so far to save_checkpoint.
        return BatchExecutionResult(
            results=[],
            checkpoint=BatchCheckpoint(
                completed_ids=[],
                failed_ids=[],
                total_cost_usd=0.0,
                tokens_processed=0,
            ),
        )
