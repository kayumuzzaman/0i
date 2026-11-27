# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false

"""Exercise 19.2: approval interrupt and checkpoint resume on real LangGraph."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, Any, Literal, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.graph import (
    END,
    MemoryCheckpointer,
    append_messages,
    create_graph,
    fork_from,
    interrupt,
    last_value,
    resume_graph,
    thread_config,
)

RefundStatus = Literal[
    "evaluating", "interrupted", "approved", "rejected", "completed"
]


class RefundState(TypedDict, total=False):
    orderId: Annotated[str, last_value]
    amount: Annotated[float, last_value]
    reason: Annotated[str, last_value]
    riskScore: Annotated[float, last_value]
    status: Annotated[RefundStatus, last_value]
    refundReceiptId: Annotated[str | None, last_value]
    approverNotes: Annotated[str | None, last_value]
    trace: Annotated[list[str], append_messages]
    lastNode: Annotated[str, last_value]


class MemorySaver(MemoryCheckpointer):
    """LangGraph's real BaseCheckpointSaver, named for the exercise API."""


def evaluate_risk_node(state: RefundState) -> dict[str, Any]:
    return {
        "riskScore": 0.85 if state.get("amount", 0) > 50 else 0.2,
        "trace": ["evaluateRisk"],
        "lastNode": "evaluateRisk",
    }


def approval_gate_node(state: RefundState) -> dict[str, Any]:
    if state.get("status") in ("approved", "rejected"):
        return {"trace": ["approvalGate"], "lastNode": "approvalGate"}
    if state.get("riskScore", 0) < 0.5:
        return {
            "status": "approved",
            "trace": ["approvalGate"],
            "lastNode": "approvalGate",
        }
    decision = interrupt(
        {
            "type": "refund-approval",
            "orderId": state.get("orderId"),
            "amount": state.get("amount"),
        }
    )
    approved = decision is True or (
        isinstance(decision, dict) and decision.get("approved") is True
    )
    return {
        "status": "approved" if approved else "rejected",
        "approverNotes": decision.get("approverNotes")
        if isinstance(decision, dict)
        else None,
        "trace": ["approvalGate"],
        "lastNode": "approvalGate",
    }


def execute_refund_node(state: RefundState) -> dict[str, Any]:
    return {
        "status": "completed",
        "refundReceiptId": f"REF-{state['orderId']}-{round(state['amount'])}",
        "trace": ["executeRefund"],
        "lastNode": "executeRefund",
    }


def reject_refund_node(state: RefundState) -> dict[str, Any]:
    return {"status": "rejected", "trace": ["rejectRefund"], "lastNode": "rejectRefund"}


def should_execute_or_reject(state: RefundState) -> str:
    if state.get("status") == "interrupted":
        return END
    return "executeRefund" if state.get("status") == "approved" else "rejectRefund"


def build_refund_graph(checkpointer: MemorySaver):
    return create_graph(
        RefundState,
        {
            "evaluateRisk": evaluate_risk_node,
            "approvalGate": approval_gate_node,
            "executeRefund": execute_refund_node,
            "rejectRefund": reject_refund_node,
        },
        [
            ("evaluateRisk", "approvalGate"),
            ("executeRefund", END),
            ("rejectRefund", END),
        ],
        conditional_edges={"approvalGate": should_execute_or_reject},
        checkpointer=checkpointer,
    )


def resume_workflow(
    graph: Any,
    thread_id: str,
    decision: dict[str, Any],
) -> RefundState:
    return resume_graph(graph, thread_id, decision)  # type: ignore[return-value]


def fork_and_edit_workflow(
    graph: Any,
    thread_id: str,
    mutations: dict[str, Any],
) -> RefundState:
    """Time travel: edit state at a real checkpoint, then replay the branch."""
    amount = mutations.get("amount", 0)
    fork_from(
        graph,
        thread_id,
        "evaluateRisk",
        {
            **mutations,
            "amount": amount,
            "riskScore": 0.85 if amount > 50 else 0.2,
            "status": "evaluating",
            "lastNode": "evaluateRisk",
        },
    )
    return graph.invoke(None, config=thread_config(thread_id))  # type: ignore[return-value]
