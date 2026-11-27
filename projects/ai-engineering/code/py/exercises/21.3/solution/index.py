"""Exercise 21.3 Solution: Compensating Transactions (Saga / Undo) (Stretch)."""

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
        executed: list[tuple[SagaStep[Any], Any]] = []
        compensated_steps: list[str] = []

        for step in self.steps:
            try:
                res = step.execute()
                executed.append((step, res))
            except Exception as e:  # noqa: BLE001
                err_msg = str(e)

                # Roll back in reverse order (LIFO)
                for past_step, past_res in reversed(executed):
                    try:
                        past_step.compensate(past_res)
                        compensated_steps.append(past_step.name)
                    except Exception as comp_e:  # noqa: BLE001
                        print(f"Compensation failed for {past_step.name}: {comp_e}")

                return SagaResult(
                    success=False,
                    executed_steps=[s.name for s, _ in executed],
                    compensated_steps=compensated_steps,
                    error=err_msg,
                )

        return SagaResult(
            success=True,
            executed_steps=[s.name for s, _ in executed],
            compensated_steps=[],
        )
