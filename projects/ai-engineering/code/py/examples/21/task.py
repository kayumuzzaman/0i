"""Chapter 21 Example: durable task runner with a progress journal.

A local journal gives AT-LEAST-ONCE delivery: if the process dies after the side
effect but before the checkpoint commit, the replay invokes the action again.
Exactly-once needs the downstream API to deduplicate on the idempotency key (an
Idempotency-Key header); an outbox alone can still send twice. This example passes the key
to a small downstream ledger that deduplicates, and says so plainly.
"""

from __future__ import annotations

import copy
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, cast

ActionFn = Callable[[dict[str, Any], str], str]


@dataclass
class TaskStep:
    id: str
    idempotency_key: str
    action: str
    params: dict[str, Any]


@dataclass
class StepRecord:
    step_id: str
    idempotency_key: str
    status: str
    output: str
    timestamp: str


@dataclass
class TaskJournal:
    task_id: str
    status: str = "in_progress"
    completed_keys: dict[str, StepRecord] = field(
        default_factory=lambda: cast(dict[str, StepRecord], {})
    )
    step_history: list[StepRecord] = field(
        default_factory=lambda: cast(list[StepRecord], [])
    )


class DurableTaskRunner:
    def __init__(self, task_id: str, initial_journal: TaskJournal | None = None) -> None:
        self.journal: TaskJournal = initial_journal or TaskJournal(task_id=task_id)
        self.execution_count: dict[str, int] = {}

    def get_journal(self) -> TaskJournal:
        return copy.deepcopy(self.journal)

    def execute_step(self, step: TaskStep, action_fn: ActionFn) -> StepRecord:
        # A committed key is skipped locally. This is only a local optimisation:
        # it cannot cover the crash window between effect and checkpoint.
        if step.idempotency_key in self.journal.completed_keys:
            return self.journal.completed_keys[step.idempotency_key]

        self.execution_count[step.action] = self.execution_count.get(step.action, 0) + 1
        # The key goes to the downstream system so IT can deduplicate.
        output = action_fn(step.params, step.idempotency_key)

        record = StepRecord(
            step_id=step.id,
            idempotency_key=step.idempotency_key,
            status="completed",
            output=output,
            timestamp="2026-11-22T00:00:00Z",  # deterministic timestamp for output parity
        )
        self.journal.completed_keys[step.idempotency_key] = record
        self.journal.step_history.append(record)
        return record


def run_durable_workflow() -> None:
    steps: list[TaskStep] = [
        TaskStep("step_1", "idem_kestrel_triage_001", "fetch_incident_logs", {"incidentId": "INC-842"}),
        TaskStep("step_2", "idem_kestrel_triage_002", "generate_remediation_plan", {"incidentId": "INC-842", "priority": "P1"}),
        TaskStep("step_3", "idem_kestrel_triage_003", "notify_oncall_engineer", {"incidentId": "INC-842", "channel": "slack"}),
    ]
    # Stand-in for a downstream API that honours the idempotency key.
    downstream_ledger: dict[str, str] = {}

    def downstream(key: str, message: str) -> str:
        if key in downstream_ledger:
            return f"{downstream_ledger[key]} (downstream duplicate suppressed)"
        downstream_ledger[key] = message
        return message

    print("=== Phase 1: Initial Execution (Interrupted after Step 2) ===")
    runner1 = DurableTaskRunner("task_inc_842")

    runner1.execute_step(steps[0], lambda p, k: f"Fetched 14 error logs for {p['incidentId']}")
    print(f"Executed: {steps[0].action} (Total calls: {runner1.execution_count[steps[0].action]})")

    runner1.execute_step(steps[1], lambda p, k: f"Generated P1 runbook for {p['incidentId']}")
    print(f"Executed: {steps[1].action} (Total calls: {runner1.execution_count[steps[1].action]})")

    # A crash here commits neither Step 3's journal entry nor any downstream
    # call; a crash AFTER its side effect but BEFORE the commit would replay it.
    print("SIMULATED CRASH / WORKER SHUTDOWN")
    saved_journal = runner1.get_journal()
    saved_journal.status = "interrupted"

    print("\n=== Phase 2: Resume from Journal ===")
    runner2 = DurableTaskRunner("task_inc_842", saved_journal)

    def action_wrapper(p: dict[str, Any], key: str) -> str:
        if p.get("channel"):
            return downstream(key, f"Dispatched alert to {p['channel']} for {p['incidentId']}")
        return f"Recomputed {p['incidentId']}"

    for step in steps:
        res = runner2.execute_step(step, action_wrapper)
        print(f"Step {step.id} ({step.action}): {res.output}")

    # Demonstrate the crash window: same key re-sent downstream after a replay.
    replay = downstream("idem_kestrel_triage_003", "Dispatched alert to slack for INC-842")
    print(f"Replayed downstream call: {replay}")

    print("\n=== Execution Summary ===")
    print(f"Total notifications dispatched: {runner2.execution_count.get('notify_oncall_engineer', 0)}")
    print("Delivery is at-least-once locally; exactly-once requires downstream dedupe on the key.")


if __name__ == "__main__":
    run_durable_workflow()
