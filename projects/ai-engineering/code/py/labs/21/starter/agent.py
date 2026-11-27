"""Lab 21: Ambient Overnight Triage Agent (Python starter).

YOUR TASK: build a real LangGraph StateGraph with a checkpointer. The publish
node must write to a downstream ledger, interrupt inside the node, and rely on
a local idempotency guard plus downstream dedupe for exactly one draft.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, cast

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


def create_downstream_ledger() -> Any:
    raise NotImplementedError("TODO: create_downstream_ledger - dedupe by idempotency key")


def text_from_responses_items(items: list[dict[str, Any]]) -> str:
    raise NotImplementedError("TODO: text_from_responses_items - read the recorded decision")


default_triage_recordings: dict[str, list[dict[str, Any]]] = {}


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
