"""Exercise 39.2 Solution: Tool Approval Gate with Dry Run Simulation."""

from typing import Any


class ApprovalDryRunManager:
    def preview_action(self, proposal: dict[str, Any]) -> dict[str, Any]:
        impact = proposal.get("impact", "READ_ONLY")
        tool = proposal.get("tool", "")
        args = proposal.get("args", {})
        is_dangerous = impact == "MUTATING_HIGH"
        changes: list[str] = []

        if impact == "READ_ONLY":
            changes.append(f"Read inspection for {tool}")
        elif impact == "MUTATING_LOW":
            changes.append(f"Low-risk modification to {args}")
        else:
            changes.append(f"High-risk destructive update on {tool}: {args}")

        return {
            "wouldExecute": True,
            "simulatedChanges": changes,
            "requiresApproval": is_dangerous,
        }

    def evaluate_execution_gate(
        self, proposal: dict[str, Any], user_approved: bool
    ) -> dict[str, Any]:
        impact = proposal.get("impact", "READ_ONLY")
        if impact != "MUTATING_HIGH":
            return {
                "canExecute": True,
                "reason": "Autonomous execution permitted for non-critical impact.",
            }

        if not user_approved:
            return {
                "canExecute": False,
                "reason": "High-impact tool execution denied: missing operator approval.",
            }

        return {
            "canExecute": True,
            "reason": "Operator verified and approved high-impact action.",
        }
