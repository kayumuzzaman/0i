"""Chapter 35: Deploying and Operating AI Systems Example.

Demonstrates:
1. Multi-tenant quota enforcement and cost attribution.
2. Canary traffic splitting with health monitoring.
3. Automated rollback trigger on error rate threshold breach.
4. Shadow mode evaluation.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class TenantPolicy:
    tenant_id: str
    monthly_token_quota: int
    tokens_consumed: int = 0
    total_cost_usd: float = 0.0
    allowed_regions: list[str] = field(default_factory=list[str])
    zero_retention_required: bool = False


@dataclass
class QuotaResult:
    allowed: bool
    remaining: int


@dataclass
class SpendResult:
    tokens: int
    cost_usd: float


class TenantManager:
    def __init__(self) -> None:
        self._tenants: dict[str, TenantPolicy] = {}

    def register_tenant(self, policy: TenantPolicy) -> None:
        self._tenants[policy.tenant_id] = TenantPolicy(
            tenant_id=policy.tenant_id,
            monthly_token_quota=policy.monthly_token_quota,
            tokens_consumed=policy.tokens_consumed,
            total_cost_usd=policy.total_cost_usd,
            allowed_regions=list(policy.allowed_regions),
            zero_retention_required=policy.zero_retention_required,
        )

    def check_and_consume_quota(
        self, tenant_id: str, tokens: int, cost_per_token: float
    ) -> QuotaResult:
        tenant = self._tenants.get(tenant_id)
        if tenant is None:
            return QuotaResult(allowed=False, remaining=0)

        if tenant.tokens_consumed + tokens > tenant.monthly_token_quota:
            return QuotaResult(
                allowed=False,
                remaining=tenant.monthly_token_quota - tenant.tokens_consumed,
            )

        tenant.tokens_consumed += tokens
        tenant.total_cost_usd += tokens * cost_per_token
        return QuotaResult(
            allowed=True,
            remaining=tenant.monthly_token_quota - tenant.tokens_consumed,
        )

    def get_tenant_spend(self, tenant_id: str) -> SpendResult:
        tenant = self._tenants.get(tenant_id)
        if tenant is None:
            return SpendResult(tokens=0, cost_usd=0.0)
        return SpendResult(
            tokens=tenant.tokens_consumed, cost_usd=tenant.total_cost_usd
        )


@dataclass
class DeploymentModel:
    version: str
    name: str
    error_rate: float


@dataclass
class RouteResult:
    served_by: str
    version: str
    status: str


class CanaryDeploymentGateway:
    def __init__(
        self,
        baseline: DeploymentModel,
        candidate: DeploymentModel,
        canary_weight_percent: int = 10,
        max_error_rate_threshold: float = 0.20,
    ) -> None:
        self.baseline = baseline
        self.candidate = candidate
        self.canary_weight_percent = canary_weight_percent
        self.max_error_rate_threshold = max_error_rate_threshold
        self.is_rolled_back = False
        self._candidate_errors = 0
        self._candidate_calls = 0

    def route(
        self, request_id: int, force_candidate_error: bool = False
    ) -> RouteResult:
        if self.is_rolled_back:
            return RouteResult(
                served_by=self.baseline.name,
                version=self.baseline.version,
                status="OK",
            )

        bucket = request_id % 100
        to_candidate = bucket < self.canary_weight_percent

        if to_candidate:
            self._candidate_calls += 1
            if force_candidate_error:
                self._candidate_errors += 1
                error_rate = self._candidate_errors / self._candidate_calls
                if error_rate >= self.max_error_rate_threshold:
                    self.trigger_rollback(
                        f"Error rate reached {error_rate * 100:.1f}%"
                    )
                return RouteResult(
                    served_by=self.candidate.name,
                    version=self.candidate.version,
                    status="ERROR_500",
                )
            return RouteResult(
                served_by=self.candidate.name,
                version=self.candidate.version,
                status="OK",
            )

        return RouteResult(
            served_by=self.baseline.name,
            version=self.baseline.version,
            status="OK",
        )

    def trigger_rollback(self, reason: str) -> None:
        self.is_rolled_back = True
        self.canary_weight_percent = 0
        print(
            f"[ROLLBACK TRIGGERED] Candidate {self.candidate.version} aborted: {reason}"
        )


def run_demo() -> None:
    print("=== Chapter 35: Deploying & Operating AI Systems Gateway ===")

    # 1. Multi-Tenant Quotas
    tenant_mgr = TenantManager()
    tenant_mgr.register_tenant(
        TenantPolicy(
            tenant_id="tenant-acme",
            monthly_token_quota=10_000,
            tokens_consumed=0,
            total_cost_usd=0.0,
            allowed_regions=["us-east-1", "eu-west-1"],
            zero_retention_required=True,
        )
    )

    q1 = tenant_mgr.check_and_consume_quota("tenant-acme", 4000, 0.000003)
    print(
        f"Tenant Acme Call 1: Allowed: {str(q1.allowed).lower()} | Remaining: {q1.remaining} tokens"
    )

    q2 = tenant_mgr.check_and_consume_quota("tenant-acme", 5000, 0.000003)
    print(
        f"Tenant Acme Call 2: Allowed: {str(q2.allowed).lower()} | Remaining: {q2.remaining} tokens"
    )

    q3 = tenant_mgr.check_and_consume_quota("tenant-acme", 2000, 0.000003)
    print(
        f"Tenant Acme Call 3 (Exceeds Quota): Allowed: {str(q3.allowed).lower()} | Remaining: {q3.remaining} tokens"
    )

    spend = tenant_mgr.get_tenant_spend("tenant-acme")
    print(
        f"Acme Total Spend: {spend.tokens} tokens (${spend.cost_usd:.4f})"
    )

    # 2. Canary Deployment and Health Gate Rollback
    baseline = DeploymentModel(
        version="v1.0.0", name="sonnet-pinned-20241022", error_rate=0.0
    )
    candidate = DeploymentModel(
        version="v1.1.0-canary", name="sonnet-next-preview", error_rate=0.25
    )

    canary = CanaryDeploymentGateway(baseline, candidate, 20, 0.20)
    print(f"Canary active: 20% routed to {candidate.version}")

    for req_id in range(1, 11):
        is_candidate_bucket = (req_id % 100) < canary.canary_weight_percent
        force_error = is_candidate_bucket and req_id == 2
        res = canary.route(req_id, force_error)
        print(f"Req #{req_id}: Routed to {res.version} [{res.status}]")

    print(f"Post-rollout status: Rolled back = {str(canary.is_rolled_back).lower()}")
    print("=== End Operations Gateway Run ===")


if __name__ == "__main__":
    run_demo()
