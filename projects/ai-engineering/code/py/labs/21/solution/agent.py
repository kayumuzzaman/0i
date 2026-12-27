# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Lab 21: Ambient Overnight Triage Agent (Python solution).

A real LangGraph StateGraph with a MemorySaver checkpointer. The ``publish``
node writes to a downstream ledger and then interrupts INSIDE the node, so
resuming replays the side effect — the genuine crash window. A local
idempotency guard plus downstream dedupe on the key keep exactly one draft.
"""

from __future__ import annotations

import copy
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated, Any, Literal, Protocol, TypedDict, cast

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from shared.agents import AgentMessage, ResponsesItem, from_responses_items
from shared.live import responses_seam_from_env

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


class DownstreamLedger(Protocol):
    def publish(self, key: str, draft: TriageDraft) -> dict[str, bool]: ...

    def size(self) -> int: ...

    def keys(self) -> list[str]: ...


def create_downstream_ledger() -> DownstreamLedger:
    entries: dict[str, TriageDraft] = {}

    class Ledger:
        def publish(self, key: str, draft: TriageDraft) -> dict[str, bool]:
            if key in entries:
                return {"created": False}
            entries[key] = draft
            return {"created": True}

        def size(self) -> int:
            return len(entries)

        def keys(self) -> list[str]:
            return list(entries)

    return Ledger()


class TriageResponsesSeam(Protocol):
    responses: Any


def text_from_responses_items(items: list[ResponsesItem]) -> str:
    """Extract the assistant's recorded decision from Responses wire items."""
    messages: list[AgentMessage] = from_responses_items(items)
    return "\n".join(m["content"] for m in messages if m.get("content"))


#: The shipped typed recording, keyed by issue id. Values are recorded Responses
#: output, not a severity rule computed at run time.
default_triage_recordings: dict[str, list[ResponsesItem]] = {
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


#: The instruction a live model gets with each issue (``LIVE=1`` only).
TRIAGE_SYSTEM = (
    "You triage one Kestrel issue overnight. The issue arrives as JSON. Answer "
    "with one sentence that starts 'Decision:' and says what to do with it."
)


def recorded_triage_provider(
    script: dict[str, list[ResponsesItem]],
) -> TriageResponsesSeam:
    """Fail closed on an id that is not in the recording."""

    class Provider:
        def __init__(self) -> None:
            self.responses = self

        def create(self, params: dict[str, Any]) -> dict[str, Any]:
            raw = json.loads(params["input"][0]["content"])
            items = script.get(raw["id"])
            if items is None:
                raise RuntimeError(f'No recorded triage response for issue {raw["id"]}')
            return {"output": list(items)}

    return Provider()


@dataclass
class TriageEvidence:
    inbox: list[TriageDraft]
    completed_issue_ids: list[str]
    downstream_size: int
    downstream_keys: list[str]
    replays: int
    resumes: int


def _replace(_a: Any, b: Any) -> Any:
    return b


def _append(a: list[Any] | None, b: list[Any]) -> list[Any]:
    return [*(a or []), *b]


class TriageState(TypedDict):
    issues: Annotated[list[dict[str, Any]], _replace]
    index: Annotated[int, _replace]
    completedIssueIds: Annotated[list[str], _append]
    inbox: Annotated[list[dict[str, Any]], _append]
    lastProcessedId: Annotated[str, _replace]


def _draft_to_dict(draft: TriageDraft) -> dict[str, Any]:
    return {
        "issueId": draft.issue_id,
        "idempotencyKey": draft.idempotency_key,
        "proposedAction": draft.proposed_action,
        "status": draft.status,
        "timestamp": draft.timestamp,
    }


def _draft_from_dict(raw: dict[str, Any]) -> TriageDraft:
    return TriageDraft(
        issue_id=raw["issueId"],
        idempotency_key=raw["idempotencyKey"],
        proposed_action=raw["proposedAction"],
        status=cast(DraftStatus, raw["status"]),
        timestamp=raw["timestamp"],
    )


class AmbientTriageAgent:
    def __init__(
        self,
        initial_checkpoint: AgentCheckpoint | None = None,
        provider: TriageResponsesSeam | None = None,
        downstream: DownstreamLedger | None = None,
        checkpointer: MemorySaver | None = None,
        thread_id: str | None = None,
    ) -> None:
        self.checkpoint: AgentCheckpoint = (
            copy.deepcopy(initial_checkpoint)
            if initial_checkpoint
            else AgentCheckpoint()
        )
        # Offline: the recording. With LIVE=1: a local model decides (shared.live).
        self.provider = provider or responses_seam_from_env(
            recorded_triage_provider(default_triage_recordings), TRIAGE_SYSTEM
        )
        self.downstream = downstream or create_downstream_ledger()
        self.checkpointer = checkpointer or MemorySaver()
        self.thread_id = thread_id or f"triage-{id(self)}"
        self.replays = 0
        self.resumes = 0
        self._last_newly_processed = 0

    def get_checkpointer(self) -> MemorySaver:
        return self.checkpointer

    def get_downstream(self) -> DownstreamLedger:
        return self.downstream

    def _build_graph(self) -> Any:
        def classify(state: TriageState) -> dict[str, Any]:
            if state["index"] >= len(state["issues"]):
                return {}
            raw = state["issues"][state["index"]]
            issue = IssueItem(
                id=raw["id"],
                title=raw["title"],
                description=raw["description"],
                severity=cast(Severity, raw["severity"]),
            )
            if issue.id in state["completedIssueIds"]:
                return {}
            recorded = self.provider.responses.create(
                {
                    "model": "recorded-fixture",
                    "input": [{"role": "user", "content": json.dumps(raw)}],
                }
            )
            action = text_from_responses_items(recorded["output"])
            if not action:
                raise RuntimeError(
                    f'Recorded triage response for {issue.id} has no assistant text'
                )
            draft = TriageDraft(
                issue_id=issue.id,
                idempotency_key=f"triage_draft_{issue.id}",
                proposed_action=action,
                status="pending_approval",
                timestamp="2026-11-22T00:00:00Z",
            )
            return {"inbox": [_draft_to_dict(draft)]}

        def publish(state: TriageState) -> dict[str, Any]:
            raw = state["issues"][state["index"]]
            key = f"triage_draft_{raw['id']}"
            if raw["id"] in state["completedIssueIds"]:
                return {}
            draft_dict = next(
                (d for d in state["inbox"] if d["idempotencyKey"] == key), None
            )
            if draft_dict is None:
                return {}
            result = self.downstream.publish(key, _draft_from_dict(draft_dict))
            if not result["created"]:
                self.replays += 1
            interrupt({"kind": "after-publish", "issueId": raw["id"]})
            return {
                "completedIssueIds": [raw["id"]],
                "lastProcessedId": raw["id"],
            }

        def advance(state: TriageState) -> dict[str, Any]:
            return {"index": state["index"] + 1}

        return (
            StateGraph(TriageState)
            .add_node("classify", classify)
            .add_node("publish", publish)
            .add_node("advance", advance)
            .add_edge(START, "classify")
            .add_edge("classify", "publish")
            .add_edge("publish", "advance")
            .add_conditional_edges(
                "advance",
                lambda state: (
                    "classify"
                    if state["index"] < len(state["issues"])
                    else END
                ),
            )
            .compile(checkpointer=self.checkpointer)
        )

    def _commit(self, result: dict[str, Any], before: set[str]) -> None:
        drafts = [_draft_from_dict(d) for d in result.get("inbox", [])]
        completed = list(result.get("completedIssueIds", []))
        self.checkpoint = AgentCheckpoint(
            last_processed_id=result.get("lastProcessedId") or None,
            completed_issue_ids=completed,
            inbox=drafts,
        )
        self._last_newly_processed = len([i for i in completed if i not in before])

    def _drive(
        self,
        issues: list[IssueItem],
        config: dict[str, Any],
    ) -> dict[str, Any]:
        before = set(self.checkpoint.completed_issue_ids)
        graph = self._build_graph()
        result = graph.invoke(
            {
                "issues": [vars(i) for i in issues],
                "index": 0,
                "completedIssueIds": list(self.checkpoint.completed_issue_ids),
                "inbox": [_draft_to_dict(d) for d in self.checkpoint.inbox],
                "lastProcessedId": self.checkpoint.last_processed_id or "",
            },
            config,
        )
        guard = 0
        while result.get("__interrupt__") and guard < 100:
            guard += 1
            self.resumes += 1
            graph = self._build_graph()  # a fresh worker after the previous died
            result = graph.invoke(Command(resume="worker-restarted"), config)
        self._commit(result, before)
        return result

    def triage_issue(self, issue: IssueItem) -> TriageDraft | None:
        config = {
            "configurable": {
                "thread_id": f"{self.thread_id}-issue-{issue.id}-{id(object())}"
            }
        }
        self._drive([issue], config)
        return next(
            (d for d in self.checkpoint.inbox if d.issue_id == issue.id), None
        )

    def run_triage_batch(self, issues: list[IssueItem]) -> int:
        config = {
            "configurable": {
                "thread_id": f"{self.thread_id}-batch-{id(object())}"
            }
        }
        self._drive(issues, config)
        return self._last_newly_processed

    def run_with_kill_and_resume(self, issues: list[IssueItem]) -> TriageEvidence:
        self.replays = 0
        self.resumes = 0
        config = {"configurable": {"thread_id": f"{self.thread_id}-kill"}}
        graph = self._build_graph()
        interrupted = graph.invoke(
            {
                "issues": [vars(i) for i in issues],
                "index": 0,
                "completedIssueIds": [],
                "inbox": [],
                "lastProcessedId": "",
            },
            config,
        )
        if not interrupted.get("__interrupt__"):
            raise RuntimeError("Expected a mid-run interrupt after the first publish")

        result = interrupted
        guard = 0
        while result.get("__interrupt__") and guard < 100:
            guard += 1
            self.resumes += 1
            restarted = self._build_graph()
            result = restarted.invoke(Command(resume="worker-restarted"), config)
        self._commit(result, set())
        self.run_triage_batch(issues)  # a resumed worker re-runs the batch

        return TriageEvidence(
            inbox=self.checkpoint.inbox,
            completed_issue_ids=self.checkpoint.completed_issue_ids,
            downstream_size=self.downstream.size(),
            downstream_keys=self.downstream.keys(),
            replays=self.replays,
            resumes=self.resumes,
        )
