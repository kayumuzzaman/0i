"""Lab 35 Solution: multi-tenant deployment gateway with real config.

Flags, canary bucketing and rollback are evaluated from actual calls to a
typed provider seam. ScriptedReleaseProvider injects recorded outputs and real
exceptions; no `simulate_candidate_error` boolean decides the outcome. There
is no hosted deploy pipeline offline: the config object is the seam a
deployment system populates, and the evaluation logic is the real thing.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Literal

from shared.live import LiveError, LiveProvider, live_provider


@dataclass
class TenantDataPolicy:
    tenant_id: str
    monthly_token_quota: int
    tokens_consumed: int = 0
    total_cost_usd: float = 0.0
    allowed_regions: list[str] = field(default_factory=list[str])
    zero_data_retention: bool = False
    byok_endpoint: str | None = None


@dataclass
class ComplianceResult:
    compliant: bool
    reason: str | None = None


@dataclass
class QuotaResult:
    allowed: bool
    remaining: int


class TenantPolicyManager:
    def __init__(self) -> None:
        self._tenants: dict[str, TenantDataPolicy] = {}

    def register_tenant(self, policy: TenantDataPolicy) -> None:
        self._tenants[policy.tenant_id] = TenantDataPolicy(
            tenant_id=policy.tenant_id,
            monthly_token_quota=policy.monthly_token_quota,
            tokens_consumed=policy.tokens_consumed,
            total_cost_usd=policy.total_cost_usd,
            allowed_regions=list(policy.allowed_regions),
            zero_data_retention=policy.zero_data_retention,
            byok_endpoint=policy.byok_endpoint,
        )

    def get_tenant(self, tenant_id: str) -> TenantDataPolicy | None:
        return self._tenants.get(tenant_id)

    def validate_data_compliance(
        self,
        tenant_id: str,
        target_region: str,
        is_zero_retention_model: bool,
    ) -> ComplianceResult:
        tenant = self._tenants.get(tenant_id)
        if tenant is None:
            return ComplianceResult(compliant=False, reason="Tenant not registered")
        if target_region not in tenant.allowed_regions:
            return ComplianceResult(
                compliant=False,
                reason=f"Region {target_region} not allowed by tenant policy",
            )
        if tenant.zero_data_retention and not is_zero_retention_model:
            return ComplianceResult(
                compliant=False,
                reason="Model does not satisfy zero data retention requirement",
            )
        return ComplianceResult(compliant=True)

    def consume_tokens(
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

    def return_tokens(self, tenant_id: str, tokens: int, cost_per_token: float) -> None:
        """Undo one ``consume_tokens``: the call it paid for never answered."""
        tenant = self._tenants.get(tenant_id)
        if tenant is not None:
            tenant.tokens_consumed -= tokens
            tenant.total_cost_usd -= tokens * cost_per_token


@dataclass
class ModelRelease:
    version: str
    endpoint: str
    cost_per_token: float
    expected_latency_ms: int
    zero_data_retention: bool


@dataclass
class ProviderOutput:
    text: str
    tokens: int
    latency_ms: int


class ProviderError(Exception):
    """A release provider call failed or had no recorded output."""


class ReleaseProvider:
    """The typed provider seam behind each release."""

    def generate(self, prompt: str) -> ProviderOutput:
        raise NotImplementedError


class ScriptedReleaseProvider(ReleaseProvider):
    """Recorded release behaviour keyed by prompt, with scripted failures."""

    def __init__(
        self,
        responses: dict[str, ProviderOutput],
        failure_calls: list[int] | None = None,
    ) -> None:
        self.responses = responses
        self.failure_calls = set(failure_calls or [])
        self.calls = 0

    def generate(self, prompt: str) -> ProviderOutput:
        self.calls += 1
        if self.calls in self.failure_calls:
            raise ProviderError(f"release provider outage on call {self.calls}")
        recorded = self.responses.get(prompt)
        if recorded is None:
            raise ProviderError(f"no recorded output for prompt: {prompt}")
        return recorded



class LiveReleaseProvider(ReleaseProvider):
    """A local model behind the same seam (``LIVE=1``, ``shared.live``).

    A server error or an unreachable model raises ``ProviderError``, so the
    rollback logic sees a real failure.
    """

    def __init__(self, live: LiveProvider) -> None:
        self.live = live
        self.calls = 0

    def generate(self, prompt: str) -> ProviderOutput:
        self.calls += 1
        started = time.monotonic()
        try:
            result = self.live.chat([{"role": "user", "content": prompt}])
        except LiveError as error:
            raise ProviderError(f"live release provider: {error}") from error
        usage = result["usage"]
        return ProviderOutput(
            text=result["text"],
            tokens=usage["inputTokens"] + usage["outputTokens"],
            latency_ms=int((time.monotonic() - started) * 1000),
        )


def release_provider_from_env(recorded: ReleaseProvider) -> ReleaseProvider:
    """Offline: ``recorded``, unchanged. With ``LIVE=1``: a local model."""
    live = live_provider()
    return recorded if live is None else LiveReleaseProvider(live)

@dataclass
class RollbackPolicy:
    min_samples: int
    max_error_rate: float
    max_p95_latency_ms: int


@dataclass
class DeploymentConfig:
    flags: dict[str, bool]
    canary_percent: int
    rollback_policy: RollbackPolicy


@dataclass
class DeploymentRequest:
    request_id: str
    user_id: str
    tenant_id: str
    prompt: str
    tokens: int
    target_region: str


DeploymentStatus = Literal[
    "OK", "REJECTED_COMPLIANCE", "REJECTED_QUOTA", "ERROR_UPSTREAM", "DISABLED_BY_FLAG"
]


@dataclass
class DeploymentResponse:
    request_id: str
    served_by_version: str
    response: str
    status: DeploymentStatus
    cost_usd: float
    latency_ms: int
    bucket: int
    flag_applied: str | None


class DeploymentGateway:
    def __init__(
        self,
        baseline: ModelRelease,
        candidate: ModelRelease,
        tenant_manager: TenantPolicyManager,
        config: DeploymentConfig,
        providers: dict[str, ReleaseProvider],
    ) -> None:
        self.baseline = baseline
        self.candidate = candidate
        self.tenant_manager = tenant_manager
        self.config = config
        self.providers = providers
        self.canary_percent = config.canary_percent
        self.is_rolled_back = False
        self.rollback_reason: str | None = None
        self._candidate_calls = 0
        self._candidate_errors = 0
        self._candidate_latencies: list[int] = []

    @staticmethod
    def hash_user(user_id: str) -> int:
        h = 0
        for ch in user_id:
            h = ((h << 5) - h) + ord(ch)
            h = h & 0xFFFFFFFF
            if h >= 0x80000000:
                h -= 0x100000000
        return abs(h) % 100

    def _evaluate_rollback(self) -> None:
        policy = self.config.rollback_policy
        if self._candidate_calls < policy.min_samples:
            return
        ordered = sorted(self._candidate_latencies)
        p95 = ordered[min(int(len(ordered) * 0.95), len(ordered) - 1)] if ordered else 0
        error_rate = self._candidate_errors / self._candidate_calls
        if error_rate > policy.max_error_rate:
            self._rollback(f"Error rate {error_rate * 100:.1f}% exceeded threshold")
        elif p95 > policy.max_p95_latency_ms:
            self._rollback(f"Candidate p95 {p95}ms exceeded {policy.max_p95_latency_ms}ms")

    def _rollback(self, reason: str) -> None:
        self.is_rolled_back = True
        self.canary_percent = 0
        self.rollback_reason = reason

    def route(self, req: DeploymentRequest) -> DeploymentResponse:
        bucket = DeploymentGateway.hash_user(req.user_id)

        if self.config.flags.get("kill_switch") is True:
            return DeploymentResponse(
                request_id=req.request_id,
                served_by_version="none",
                response="disabled by flag",
                status="DISABLED_BY_FLAG",
                cost_usd=0.0,
                latency_ms=0,
                bucket=bucket,
                flag_applied="kill_switch",
            )

        selected = self.baseline
        flag_applied: str | None = None
        force_flag = f"force_candidate:{req.user_id}"
        if self.is_rolled_back:
            pass  # a rolled-back candidate serves nobody, whatever a flag says
        elif self.config.flags.get(force_flag) is True:
            selected = self.candidate
            flag_applied = force_flag
        elif self.canary_percent > 0 and bucket < self.canary_percent:
            selected = self.candidate

        compliance = self.tenant_manager.validate_data_compliance(
            req.tenant_id, req.target_region, selected.zero_data_retention
        )
        if not compliance.compliant and selected is self.candidate:
            # The policy bars the candidate for this tenant. The baseline may still serve it.
            selected = self.baseline
            flag_applied = None
            compliance = self.tenant_manager.validate_data_compliance(
                req.tenant_id, req.target_region, selected.zero_data_retention
            )
        if not compliance.compliant:
            return DeploymentResponse(
                request_id=req.request_id,
                served_by_version="none",
                response=f"Policy Violation: {compliance.reason}",
                status="REJECTED_COMPLIANCE",
                cost_usd=0.0,
                latency_ms=5,
                bucket=bucket,
                flag_applied=flag_applied,
            )

        quota = self.tenant_manager.consume_tokens(
            req.tenant_id, req.tokens, selected.cost_per_token
        )
        if not quota.allowed:
            return DeploymentResponse(
                request_id=req.request_id,
                served_by_version="none",
                response="Monthly token quota exceeded",
                status="REJECTED_QUOTA",
                cost_usd=0.0,
                latency_ms=5,
                bucket=bucket,
                flag_applied=flag_applied,
            )

        provider = self.providers.get(selected.version)
        if provider is None:
            self.tenant_manager.return_tokens(req.tenant_id, req.tokens, selected.cost_per_token)
            return DeploymentResponse(
                request_id=req.request_id,
                served_by_version=selected.version,
                response="no provider configured",
                status="ERROR_UPSTREAM",
                cost_usd=0.0,
                latency_ms=0,
                bucket=bucket,
                flag_applied=flag_applied,
            )
        try:
            result = provider.generate(req.prompt)
        except ProviderError:
            self.tenant_manager.return_tokens(req.tenant_id, req.tokens, selected.cost_per_token)
            if selected.version == self.candidate.version:
                self._candidate_calls += 1
                self._candidate_errors += 1
                self._evaluate_rollback()
            return DeploymentResponse(
                request_id=req.request_id,
                served_by_version=selected.version,
                response="upstream provider failed",
                status="ERROR_UPSTREAM",
                cost_usd=0.0,
                latency_ms=0,
                bucket=bucket,
                flag_applied=flag_applied,
            )

        if selected.version == self.candidate.version:
            self._candidate_calls += 1
            self._candidate_latencies.append(result.latency_ms)
            self._evaluate_rollback()
        return DeploymentResponse(
            request_id=req.request_id,
            served_by_version=selected.version,
            response=result.text,
            status="OK",
            cost_usd=req.tokens * selected.cost_per_token,
            latency_ms=result.latency_ms,
            bucket=bucket,
            flag_applied=flag_applied,
        )
