"""Exercise 43.1 Starter: Tenant Quota Enforcer."""

from __future__ import annotations

from typing import TypedDict


class QuotaCheckResult(TypedDict):
    allowed: bool
    remaining: int


def check_quota(_used_tokens: int, _requested_tokens: int, _quota: int) -> QuotaCheckResult:
    # TODO: Check if requested tokens exceed quota
    return {
        "allowed": False,
        "remaining": 0,
    }
