"""Exercise 34.3 Solution: Resumable Bulk Batch Job Scheduler."""

from __future__ import annotations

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
    ) -> None:
        self.cost_per_token = cost_per_token
        self.max_retries = max_retries
        self.batch_tier_discount = batch_tier_discount

    def process_batch(
        self,
        records: list[BulkRecord],
        simulate_errors: dict[str, int] | None = None,
        existing_checkpoint: BatchCheckpoint | None = None,
    ) -> BatchExecutionResult:
        completed_set = set(
            existing_checkpoint.completed_ids if existing_checkpoint else []
        )
        failed_set = set(
            existing_checkpoint.failed_ids if existing_checkpoint else []
        )
        total_cost = (
            existing_checkpoint.total_cost_usd if existing_checkpoint else 0.0
        )
        tokens_processed = (
            existing_checkpoint.tokens_processed if existing_checkpoint else 0
        )

        results: list[BatchResultItem] = []

        for rec in records:
            if rec.id in completed_set:
                continue

            attempts = 0
            succeeded = False
            error_quota = (
                simulate_errors.get(rec.id, 0) if simulate_errors else 0
            )

            while attempts <= self.max_retries:
                if attempts < error_quota:
                    attempts += 1
                else:
                    succeeded = True
                    break

            effective_cost = (
                rec.tokens * self.cost_per_token * self.batch_tier_discount
            )

            if succeeded:
                completed_set.add(rec.id)
                total_cost += effective_cost
                tokens_processed += rec.tokens
                results.append(
                    BatchResultItem(
                        id=rec.id,
                        output=f"Processed: {rec.id}",
                        cost_usd=effective_cost,
                        retries=attempts,
                        status="COMPLETED",
                    )
                )
            else:
                failed_set.add(rec.id)
                results.append(
                    BatchResultItem(
                        id=rec.id,
                        output=f"Failed after {attempts} attempts",
                        cost_usd=0.0,
                        retries=attempts,
                        status="FAILED",
                    )
                )

        return BatchExecutionResult(
            results=results,
            checkpoint=BatchCheckpoint(
                completed_ids=list(completed_set),
                failed_ids=list(failed_set),
                total_cost_usd=total_cost,
                tokens_processed=tokens_processed,
            ),
        )
