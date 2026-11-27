"""Exercise 21.3: Compensating Transactions (Saga / Undo) (Stretch)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, TypeVar

T = TypeVar("T")


@dataclass
class SagaStep[T]:
    name: str
    execute: Callable[[], T]
    compensate: Callable[[T], None]


@dataclass
class SagaResult:
    success: bool
    executed_steps: list[str]
    compensated_steps: list[str]
    error: str | None = None


class SagaWorkflow:
    def __init__(self) -> None:
        self.steps: list[SagaStep[Any]] = []

    def add_step(self, step: SagaStep[Any]) -> SagaWorkflow:
        self.steps.append(step)
        return self

    def run(self) -> SagaResult:
        # TODO: Execute steps in sequence. If a step fails, run compensation
        # for all previously succeeded steps in reverse order.
        return SagaResult(
            success=True,
            executed_steps=[],
            compensated_steps=[],
        )
