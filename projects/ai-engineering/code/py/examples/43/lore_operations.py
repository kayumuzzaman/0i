"""Chapter 43 Example: Lore Operations (Capstone v7 Operations Core).

Demonstrates multi-tenancy, quotas, data locality routing, canary rollouts, and migration eval gates.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class TenantQuota:
    tenant_id: str
    monthly_quota: int
    token_rate_per_1k: float
    allowed_providers: list[str]
    require_local: bool


class LoreOperationsExample:
    def __init__(self) -> None:
        # Whether a provider runs on our own machines. Its name proves nothing.
        self.local_flags: dict[str, bool] = {}
        self.quotas: dict[str, TenantQuota] = {}
        self.usage: dict[str, int] = {}

    def register_provider(self, name: str, local: bool) -> None:
        self.local_flags[name] = local

    def configure_tenant(self, q: TenantQuota) -> None:
        self.quotas[q.tenant_id] = q
        if q.tenant_id not in self.usage:
            self.usage[q.tenant_id] = 0

    def record_usage(self, tenant_id: str, tokens: int) -> bool:
        q = self.quotas.get(tenant_id)
        if not q:
            return False
        current = self.usage.get(tenant_id, 0)
        if current + tokens > q.monthly_quota:
            print(f"[Quota] {tenant_id}: request {tokens} tokens rejected (quota exceeded)")
            return False
        updated = current + tokens
        self.usage[tenant_id] = updated
        cost = f"{(updated / 1000) * q.token_rate_per_1k:.4f}"
        remaining = q.monthly_quota - updated
        print(f"[Quota] {tenant_id}: used={updated} remaining={remaining} cost=${cost} allowed=true")
        return True

    def check_policy(self, tenant_id: str, provider: str) -> bool:
        q = self.quotas.get(tenant_id)
        if not q:
            return False

        if provider not in q.allowed_providers:
            print(f"[Policy] {tenant_id} -> {provider}: approved=false (unlisted provider)")
            return False

        if q.require_local and not self.local_flags.get(provider):
            print(f"[Policy] {tenant_id} -> {provider}: approved=false (not a local provider)")
            return False

        print(f"[Policy] {tenant_id} -> {provider}: approved=true")
        return True


def main() -> None:
    ops = LoreOperationsExample()
    ops.register_provider("ollama_local", True)
    ops.register_provider("mistral_eu", False)
    ops.register_provider("public_cloud_us", False)

    # 1. Quota & Cost Attribution
    ops.configure_tenant(
        TenantQuota(
            tenant_id="tenant_finance",
            monthly_quota=5000,
            token_rate_per_1k=0.002,
            allowed_providers=["ollama_local", "mistral_eu"],
            require_local=True,
        )
    )

    ops.record_usage("tenant_finance", 2000)
    ops.record_usage("tenant_finance", 4000)

    # 2. Data Locality Policy
    ops.configure_tenant(
        TenantQuota(
            tenant_id="tenant_eu_gov",
            monthly_quota=10000,
            token_rate_per_1k=0.0015,
            allowed_providers=["ollama_local", "public_cloud_us"],
            require_local=True,
        )
    )

    ops.check_policy("tenant_eu_gov", "ollama_local")
    ops.check_policy("tenant_eu_gov", "public_cloud_us")
    ops.check_policy("tenant_finance", "mistral_eu")

    # 3. Canary & Circuit Breaker
    errors = 0
    max_errors = 3
    canary_weight = 20
    primary_model = "llama-3.1-8b"
    canary_model = "llama-3.2-canary"

    def route(h: int) -> str:
        if errors >= max_errors:
            return primary_model
        return canary_model if (h % 100) < canary_weight else primary_model

    print(f"[Canary Route] hash=15 -> model={route(15)}")
    print(f"[Canary Route] hash=60 -> model={route(60)}")

    while errors < max_errors:
        errors += 1
        tripped = errors >= max_errors
        rollback = f" (rolled back to {primary_model})" if tripped else ""
        print(f"[Circuit Breaker] Error {errors} recorded. Tripped: {str(tripped).lower()}{rollback}")

    print(f"[Canary Route] hash=15 -> model={route(15)}")

    # 4. Model Migration Eval Gate
    baseline_avg = 0.83
    candidate_avg = 0.89
    min_delta = 0.05
    delta = candidate_avg - baseline_avg
    print(
        f"[Migration Gate] baseline={baseline_avg:.4f} candidate={candidate_avg:.4f} "
        f"delta={delta:+.4f} approved={str(delta >= min_delta).lower()}"
    )


if __name__ == "__main__":
    main()
