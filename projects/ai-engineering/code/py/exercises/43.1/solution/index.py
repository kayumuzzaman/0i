"""Exercise 43.1 Solution: Tenant Quota Enforcer."""

from __future__ import annotations

from typing import TypedDict


class QuotaCheckResult(TypedDict):
    allowed: bool
    remaining: int


def check_quota(used_tokens: int, requested_tokens: int, quota: int) -> QuotaCheckResult:
    if used_tokens + requested_tokens > quota:
        return {
            "allowed": False,
            "remaining": max(0, quota - used_tokens),
        }
    return {
        "allowed": True,
        "remaining": quota - (used_tokens + requested_tokens),
    }
