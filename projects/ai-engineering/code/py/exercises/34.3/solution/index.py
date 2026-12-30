"""Exercise 34.3 Solution: Resumable Bulk Batch Job Scheduler."""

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

    def _wait(self, retry: int) -> None:
        """Exponential backoff with full jitter: random up to base * 2**retry, capped."""
        ceiling = min(self.max_delay_ms, self.base_delay_ms * 2**retry)
        self.sleep(self.random_fn() * ceiling / 1000)

    def process_batch(
        self,
        records: list[BulkRecord],
        simulate_errors: dict[str, int] | None = None,
        existing_checkpoint: BatchCheckpoint | None = None,
        save_checkpoint: Callable[[BatchCheckpoint], None] | None = None,
    ) -> BatchExecutionResult:
        # A dict keeps the ids in the order in which they finished.
        completed = dict.fromkeys(
            existing_checkpoint.completed_ids if existing_checkpoint else []
        )
        failed = dict.fromkeys(
            existing_checkpoint.failed_ids if existing_checkpoint else []
        )
        total_cost = (
            existing_checkpoint.total_cost_usd if existing_checkpoint else 0.0
        )
        tokens_processed = (
            existing_checkpoint.tokens_processed if existing_checkpoint else 0
        )

        def checkpoint() -> BatchCheckpoint:
            return BatchCheckpoint(
                completed_ids=list(completed),
                failed_ids=list(failed),
                total_cost_usd=total_cost,
                tokens_processed=tokens_processed,
            )

        results: list[BatchResultItem] = []

        for rec in records:
            if rec.id in completed:
                continue

            retries = 0
            succeeded = False
            error_quota = simulate_errors.get(rec.id, 0) if simulate_errors else 0  # 429s

            while True:
                if retries >= error_quota:
                    succeeded = True
                    break
                if retries >= self.max_retries:
                    break
                self._wait(retries)
                retries += 1

            effective_cost = (
                rec.tokens * self.cost_per_token * self.batch_tier_discount
            )

            if succeeded:
                completed[rec.id] = None
                failed.pop(rec.id, None)  # it may have failed in an earlier run
                total_cost += effective_cost
                tokens_processed += rec.tokens
                results.append(
                    BatchResultItem(
                        id=rec.id,
                        output=f"Processed: {rec.id}",
                        cost_usd=effective_cost,
                        retries=retries,
                        status="COMPLETED",
                    )
                )
            else:
                failed[rec.id] = None
                results.append(
                    BatchResultItem(
                        id=rec.id,
                        output=f"Failed after {retries + 1} attempts",
                        cost_usd=0.0,
                        retries=retries,
                        status="FAILED",
                    )
                )

            # Save now, not at the end: a crash then costs at most the record in hand.
            if save_checkpoint:
                save_checkpoint(checkpoint())

        return BatchExecutionResult(results=results, checkpoint=checkpoint())
