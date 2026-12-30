"""Lab 35 Starter: multi-tenant deployment gateway with real config.

Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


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
        # TODO: register a copy of the policy.
        raise NotImplementedError

    def get_tenant(self, tenant_id: str) -> TenantDataPolicy | None:
        # TODO: return the registered policy.
        raise NotImplementedError

    def validate_data_compliance(
        self, tenant_id: str, target_region: str, is_zero_retention_model: bool
    ) -> ComplianceResult:
        # TODO: region allow-list and zero-retention requirement.
        raise NotImplementedError

    def consume_tokens(
        self, tenant_id: str, tokens: int, cost_per_token: float
    ) -> QuotaResult:
        # TODO: enforce the monthly quota and attribute cost. Add a method that gives
        # both back, for a call that failed.
        raise NotImplementedError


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
    """The typed provider seam behind each release: ScriptedReleaseProvider fills it in."""

    def generate(self, prompt: str) -> ProviderOutput:
        raise NotImplementedError


class ScriptedReleaseProvider(ReleaseProvider):
    """Recorded release behaviour keyed by prompt, with scripted failures. Given."""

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

    @staticmethod
    def hash_user(user_id: str) -> int:
        # TODO: stable bucket in [0, 100).
        raise NotImplementedError

    def route(self, req: DeploymentRequest) -> DeploymentResponse:
        # TODO: flags, compliance, sticky canary, quota, provider call, rollback.
        raise NotImplementedError
