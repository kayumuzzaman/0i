"""Exercise 23.2 Solution: Action Approval Gate."""

from __future__ import annotations


def requires_approval(action_type: str, _target_role: str, target_name: str) -> bool:
    sensitive_actions = {"submit", "delete", "purchase", "transfer"}
    if action_type.lower() in sensitive_actions:
        return True

    sensitive_keywords = ("submit", "confirm", "pay", "delete", "transfer", "buy")
    lower_name = target_name.lower()
    return any(kw in lower_name for kw in sensitive_keywords)
