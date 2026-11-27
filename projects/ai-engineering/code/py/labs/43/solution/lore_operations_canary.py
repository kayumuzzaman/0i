"""Lab 43 Solution: Lore Operations Canary & Quota Manager."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TypedDict


@dataclass
class TenantConfig:
    tenant_id: str
    monthly_quota: int
    token_rate_per_1k: float
    allowed_providers: list[str]


class UsageReport(TypedDict):
    allowed: bool
    tokens_used: int
    remaining_tokens: int
    total_cost_usd: float


class RoutingDecision(TypedDict, total=False):
    allowed: bool
    model: str
    is_canary: bool
    reason: str


class LoreOperationsCanary:
    def __init__(self) -> None:
        self.tenants: dict[str, TenantConfig] = {}
        self.usage: dict[str, int] = {}
        self.primary_model = "llama-3.1-8b"
        self.canary_model = "llama-3.2-canary"
        self.canary_weight = 0
        self.consecutive_errors = 0
        self.max_errors = 3
        self.circuit_breaker_tripped = False

    def configure_tenant(self, config: TenantConfig) -> None:
        self.tenants[config.tenant_id] = config
        if config.tenant_id not in self.usage:
            self.usage[config.tenant_id] = 0

    def record_usage(self, tenant_id: str, tokens: int) -> UsageReport:
        tenant = self.tenants.get(tenant_id)
        if not tenant:
            raise ValueError(f"Unknown tenant: {tenant_id}")

        current = self.usage.get(tenant_id, 0)
        if current + tokens > tenant.monthly_quota:
            return {
                "allowed": False,
                "tokens_used": current,
                "remaining_tokens": max(0, tenant.monthly_quota - current),
                "total_cost_usd": round((current / 1000) * tenant.token_rate_per_1k, 4),
            }

        updated = current + tokens
        self.usage[tenant_id] = updated
        cost = round((updated / 1000) * tenant.token_rate_per_1k, 4)

        return {
            "allowed": True,
            "tokens_used": updated,
            "remaining_tokens": tenant.monthly_quota - updated,
            "total_cost_usd": cost,
        }

    def configure_canary(
        self, primary: str, canary: str, weight_percent: int, max_errors: int = 3
    ) -> None:
        self.primary_model = primary
        self.canary_model = canary
        self.canary_weight = weight_percent
        self.max_errors = max_errors
        self.consecutive_errors = 0
        self.circuit_breaker_tripped = False

    def route_request(
        self, tenant_id: str, routing_hash: int, provider: str
    ) -> RoutingDecision:
        tenant = self.tenants.get(tenant_id)
        if not tenant:
            return {
                "allowed": False,
                "model": "",
                "is_canary": False,
                "reason": f"Unknown tenant: {tenant_id}",
            }

        if provider not in tenant.allowed_providers:
            return {
                "allowed": False,
                "model": "",
                "is_canary": False,
                "reason": f"Provider {provider} not allowed for tenant",
            }

        if self.circuit_breaker_tripped:
            return {"allowed": True, "model": self.primary_model, "is_canary": False}

        is_canary = (abs(routing_hash) % 100) < self.canary_weight
        return {
            "allowed": True,
            "model": self.canary_model if is_canary else self.primary_model,
            "is_canary": is_canary,
        }

    def record_canary_outcome(self, success: bool) -> None:
        if success:
            self.consecutive_errors = 0
        else:
            self.consecutive_errors += 1
            if self.consecutive_errors >= self.max_errors:
                self.circuit_breaker_tripped = True

    def is_tripped(self) -> bool:
        return self.circuit_breaker_tripped
