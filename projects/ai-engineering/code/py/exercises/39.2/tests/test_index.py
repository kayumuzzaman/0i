"""Tests for Exercise 39.2: Tool Approval Gate with Dry Run Simulation."""

from bookrun.target import load

ex = load("index")


def test_previews_read_actions_without_approval() -> None:
    mgr = ex.ApprovalDryRunManager()
    preview = mgr.preview_action(
        {"tool": "query_catalog", "args": {"filter": "prod"}, "impact": "READ_ONLY"}
    )
    assert preview["wouldExecute"] is True
    assert preview["requiresApproval"] is False

    gate = mgr.evaluate_execution_gate(
        {"tool": "query_catalog", "args": {}, "impact": "READ_ONLY"},
        user_approved=False,
    )
    assert gate["canExecute"] is True


def test_identifies_high_impact_actions_and_gates_execution() -> None:
    mgr = ex.ApprovalDryRunManager()
    proposal = {
        "tool": "purge_database",
        "args": {"cascade": True},
        "impact": "MUTATING_HIGH",
    }

    preview = mgr.preview_action(proposal)
    assert preview["requiresApproval"] is True
    assert "High-risk destructive update" in preview["simulatedChanges"][0]

    denied = mgr.evaluate_execution_gate(proposal, user_approved=False)
    assert denied["canExecute"] is False
    assert "missing operator approval" in denied["reason"]

    approved = mgr.evaluate_execution_gate(proposal, user_approved=True)
    assert approved["canExecute"] is True
