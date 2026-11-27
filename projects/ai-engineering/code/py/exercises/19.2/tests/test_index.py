# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportMissingImports=false, reportAttributeAccessIssue=false

"""Exercise 19.2 tests on the real LangGraph runtime (Python track)."""

from __future__ import annotations

from bookrun.target import load
from shared.graph import graph_history, thread_config

ex = load("index")


def refund(order_id: str, amount: float, reason: str) -> dict[str, object]:
    return {
        "orderId": order_id,
        "amount": amount,
        "reason": reason,
        "riskScore": 0,
        "status": "evaluating",
        "trace": [],
        "lastNode": "",
    }


def test_auto_approves_low_risk_refund() -> None:
    graph = ex.build_refund_graph(ex.MemorySaver())
    result = graph.invoke(
        refund("ORD-101", 25, "Item slightly delayed"), config=thread_config("order-101")
    )
    assert result["status"] == "completed"
    assert result["riskScore"] == 0.2
    assert result["refundReceiptId"] == "REF-ORD-101-25"
    assert result["trace"] == ["evaluateRisk", "approvalGate", "executeRefund"]


def test_interrupts_high_risk_refund() -> None:
    checkpointer = ex.MemorySaver()
    graph = ex.build_refund_graph(checkpointer)
    graph.invoke(refund("ORD-202", 90, "Customer unhappy"), config=thread_config("order-202"))
    snapshot = graph.get_state(thread_config("order-202"))
    assert snapshot.tasks[0].interrupts[0].value["type"] == "refund-approval"
    assert "approvalGate" in snapshot.next
    assert len(graph_history(graph, "order-202")) >= 3


def test_resumes_on_approval() -> None:
    graph = ex.build_refund_graph(ex.MemorySaver())
    graph.invoke(refund("ORD-303", 80, "Defective item"), config=thread_config("order-303"))
    resumed = ex.resume_workflow(
        graph,
        "order-303",
        {"approved": True, "approverNotes": "Verified receipt and tracking."},
    )
    assert resumed["status"] == "completed"
    assert resumed["refundReceiptId"] == "REF-ORD-303-80"
    assert "Verified receipt" in resumed["approverNotes"]


def test_resumes_on_rejection() -> None:
    graph = ex.build_refund_graph(ex.MemorySaver())
    graph.invoke(refund("ORD-404", 150, "Buyer remorse"), config=thread_config("order-404"))
    resumed = ex.resume_workflow(graph, "order-404", {"approved": False})
    assert resumed["status"] == "rejected"
    assert "refundReceiptId" not in resumed or resumed["refundReceiptId"] is None


def test_time_travel_state_editing() -> None:
    graph = ex.build_refund_graph(ex.MemorySaver())
    graph.invoke(
        refund("ORD-505", 100, "Restocking fee dispute"), config=thread_config("order-505")
    )
    forked = ex.fork_and_edit_workflow(
        graph, "order-505", {"amount": 40, "approverNotes": "Adjusted goodwill credit."}
    )
    assert forked["status"] == "completed"
    assert forked["amount"] == 40
    assert forked["riskScore"] == 0.2
    assert forked["refundReceiptId"] == "REF-ORD-505-40"


def test_mutation_rejection_never_produces_receipt() -> None:
    graph = ex.build_refund_graph(ex.MemorySaver())
    graph.invoke(refund("ORD-606", 120, "Dispute"), config=thread_config("order-606"))
    resumed = ex.resume_workflow(graph, "order-606", {"approved": False})
    assert resumed["status"] == "rejected"
    assert "refundReceiptId" not in resumed or resumed["refundReceiptId"] is None
