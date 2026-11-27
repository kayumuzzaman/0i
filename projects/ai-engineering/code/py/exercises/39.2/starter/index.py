"""Exercise 39.2 Starter: Tool Approval Gate with Dry Run Simulation."""

from typing import Any


class ApprovalDryRunManager:
    def preview_action(self, proposal: dict[str, Any]) -> dict[str, Any]:
        # TODO: Return simulation preview and approval requirement
        return {"wouldExecute": False, "simulatedChanges": [], "requiresApproval": False}

    def evaluate_execution_gate(
        self, proposal: dict[str, Any], user_approved: bool
    ) -> dict[str, Any]:
        # TODO: Gate high-impact mutations behind operator approval
        return {"canExecute": False, "reason": ""}
