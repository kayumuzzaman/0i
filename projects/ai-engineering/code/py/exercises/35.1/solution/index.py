"""Exercise 35.1 Solution: Multi-Tenant Token Quota & Cost Attribution Tracker."""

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
    def __init__(self) -> None:
        self._tenants: dict[str, TenantUsage] = {}

    def register_tenant(
        self, tenant_id: str, token_quota: int, cost_per_token: float
    ) -> None:
        self._tenants[tenant_id] = TenantUsage(
            tenant_id=tenant_id,
            token_quota=token_quota,
            tokens_used=0,
            remaining=token_quota,
            cost_usd=0.0,
            cost_per_token=cost_per_token,
        )

    def consume_tokens(self, tenant_id: str, tokens: int) -> QuotaCheckResult:
        tenant = self._tenants.get(tenant_id)
        if tenant is None:
            return QuotaCheckResult(allowed=False, remaining=0, cost_usd=0.0)

        if tenant.tokens_used + tokens > tenant.token_quota:
            return QuotaCheckResult(
                allowed=False,
                remaining=tenant.remaining,
                cost_usd=tenant.cost_usd,
            )

        tenant.tokens_used += tokens
        tenant.remaining = tenant.token_quota - tenant.tokens_used
        tenant.cost_usd += tokens * tenant.cost_per_token

        return QuotaCheckResult(
            allowed=True,
            remaining=tenant.remaining,
            cost_usd=tenant.cost_usd,
        )

    def get_tenant_usage(self, tenant_id: str) -> TenantUsage | None:
        tenant = self._tenants.get(tenant_id)
        if tenant is None:
            return None
        return TenantUsage(
            tenant_id=tenant.tenant_id,
            token_quota=tenant.token_quota,
            tokens_used=tenant.tokens_used,
            remaining=tenant.remaining,
            cost_usd=tenant.cost_usd,
            cost_per_token=tenant.cost_per_token,
        )

    def reset_period(self, tenant_id: str) -> None:
        tenant = self._tenants.get(tenant_id)
        if tenant is not None:
            tenant.tokens_used = 0
            tenant.remaining = tenant.token_quota
