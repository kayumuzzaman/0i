"""Lab 21: Ambient Overnight Triage Agent (Python starter).

YOUR TASK: build a real LangGraph StateGraph with a checkpointer. The publish
node must write to a downstream ledger, interrupt inside the node, and rely on
a local idempotency guard plus downstream dedupe for exactly one draft.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, Protocol, cast

from langgraph.checkpoint.memory import MemorySaver

__all__ = [
    "AgentCheckpoint",
    "AmbientTriageAgent",
    "DownstreamLedger",
    "IssueItem",
    "MemorySaver",
    "TriageDraft",
    "TriageEvidence",
    "create_downstream_ledger",
    "default_triage_recordings",
    "recorded_triage_provider",
    "text_from_responses_items",
]

Severity = Literal["low", "medium", "high", "critical"]
DraftStatus = Literal["pending_approval", "approved", "rejected"]


@dataclass
class IssueItem:
    id: str
    title: str
    description: str
    severity: Severity


@dataclass
class TriageDraft:
    issue_id: str
    idempotency_key: str
    proposed_action: str
    status: DraftStatus
    timestamp: str


@dataclass
class AgentCheckpoint:
    last_processed_id: str | None = None
    completed_issue_ids: list[str] = field(
        default_factory=lambda: cast(list[str], [])
    )
    inbox: list[TriageDraft] = field(default_factory=lambda: cast(list[TriageDraft], []))


@dataclass
class TriageEvidence:
    inbox: list[TriageDraft]
    completed_issue_ids: list[str]
    downstream_size: int
    downstream_keys: list[str]
    replays: int
    resumes: int


class DownstreamLedger(Protocol):
    def publish(self, key: str, draft: TriageDraft) -> dict[str, bool]: ...

    def size(self) -> int: ...

    def keys(self) -> list[str]: ...


def create_downstream_ledger() -> DownstreamLedger:
    raise NotImplementedError("TODO: create_downstream_ledger - dedupe by idempotency key")


def text_from_responses_items(items: list[dict[str, Any]]) -> str:
    raise NotImplementedError("TODO: text_from_responses_items - read the recorded decision")


# The recorded model replies, given: the tests read them from this file, so leave them as they are.
default_triage_recordings: dict[str, list[dict[str, Any]]] = {
    "ISSUE-101": [
        {
            "type": "message",
            "role": "assistant",
            "content": "Recorded decision: open a P1 incident channel for connection-pool exhaustion.",
        }
    ],
    "ISSUE-102": [
        {
            "type": "message",
            "role": "assistant",
            "content": "Recorded decision: file the footer-link typo in the docs backlog.",
        }
    ],
    "ISSUE-103": [
        {
            "type": "message",
            "role": "assistant",
            "content": "Recorded decision: page the auth on-call for sustained memory growth.",
        }
    ],
}


def recorded_triage_provider(script: dict[str, list[dict[str, Any]]]) -> Any:
    raise NotImplementedError("TODO: recorded_triage_provider - fail closed on unrecorded ids")


class AmbientTriageAgent:
    def __init__(
        self,
        initial_checkpoint: AgentCheckpoint | None = None,
        provider: Any = None,
        downstream: Any = None,
        checkpointer: Any = None,
        thread_id: str | None = None,
    ) -> None:
        raise NotImplementedError("TODO: AmbientTriageAgent.__init__")

    def get_checkpointer(self) -> Any:
        raise NotImplementedError("TODO: get_checkpointer")

    def get_downstream(self) -> Any:
        raise NotImplementedError("TODO: get_downstream")

    def triage_issue(self, issue: IssueItem) -> TriageDraft | None:
        raise NotImplementedError("TODO: triage_issue - invoke the real graph")

    def run_triage_batch(self, issues: list[IssueItem]) -> int:
        raise NotImplementedError("TODO: run_triage_batch - invoke the real graph")

    def run_with_kill_and_resume(self, issues: list[IssueItem]) -> TriageEvidence:
        raise NotImplementedError("TODO: run_with_kill_and_resume - checkpoint and resume")
