"""Exercise 35.1 Starter: Multi-Tenant Token Quota & Cost Attribution Tracker."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class TenantUsage:
    tenant_id: str
    token_quota: int
    tokens_used: int
    remaining: int
    cost_usd: float
    cost_per_token: float


@dataclass
class QuotaCheckResult:
    allowed: bool
    remaining: int
    cost_usd: float


class TenantQuotaTracker:
    def register_tenant(
        self, tenant_id: str, token_quota: int, cost_per_token: float
    ) -> None:
        # TODO: Register tenant with quota and unit cost
        pass

    def consume_tokens(self, tenant_id: str, tokens: int) -> QuotaCheckResult:
        # TODO: Enforce quota, accumulate tokens and cost
        return QuotaCheckResult(allowed=False, remaining=0, cost_usd=0.0)

    def get_tenant_usage(self, tenant_id: str) -> TenantUsage | None:
        # TODO: Return current tenant usage or None if not found
        return None

    def reset_period(self, tenant_id: str) -> None:
        # TODO: Reset token usage and remaining count
        pass
