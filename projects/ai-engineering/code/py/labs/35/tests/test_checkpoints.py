"""Tests for Lab 35: multi-tenant deployment gateway & canary rollouts."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from bookrun.target import load

lab = load("deployment_gateway")

BASELINE = lab.ModelRelease(
    version="v1.0.0",
    endpoint="https://api.example.test/v1",
    cost_per_token=0.000005,
    expected_latency_ms=400,
    zero_data_retention=True,
)
CANDIDATE = lab.ModelRelease(
    version="v1.1.0-rc1",
    endpoint="https://api.example.test/v2-preview",
    cost_per_token=0.000004,
    expected_latency_ms=320,
    zero_data_retention=True,
)


def manager() -> Any:
    mgr = lab.TenantPolicyManager()
    mgr.register_tenant(
        lab.TenantDataPolicy(
            tenant_id="tenant-saas",
            monthly_token_quota=100_000,
            tokens_consumed=0,
            total_cost_usd=0.0,
            allowed_regions=["us-east-1"],
            zero_data_retention=False,
        )
    )
    return mgr


def request(user_id: str, prompt: str) -> Any:
    return lab.DeploymentRequest(
        request_id=f"{user_id}-{prompt}",
        user_id=user_id,
        tenant_id="tenant-saas",
        prompt=prompt,
        tokens=100,
        target_region="us-east-1",
    )


def output(text: str, latency_ms: int = 120, tokens: int = 40) -> Any:
    return lab.ProviderOutput(text=text, tokens=tokens, latency_ms=latency_ms)


def config(
    canary_percent: int,
    flags: dict[str, bool] | None = None,
    rollback_policy: Any = None,
) -> Any:
    return lab.DeploymentConfig(
        flags=flags or {},
        canary_percent=canary_percent,
        rollback_policy=rollback_policy
        or lab.RollbackPolicy(min_samples=2, max_error_rate=0.25, max_p95_latency_ms=500),
    )


def test_checkpoint_1_validates_compliance_and_quotas() -> None:
    mgr = lab.TenantPolicyManager()
    mgr.register_tenant(
        lab.TenantDataPolicy(
            tenant_id="tenant-bank",
            monthly_token_quota=5000,
            tokens_consumed=0,
            total_cost_usd=0.0,
            allowed_regions=["eu-central-1"],
            zero_data_retention=True,
        )
    )
    assert mgr.validate_data_compliance("tenant-bank", "eu-central-1", True).compliant is True
    assert "not allowed" in str(mgr.validate_data_compliance("tenant-bank", "us-east-1", True).reason)
    assert "zero data retention" in str(
        mgr.validate_data_compliance("tenant-bank", "eu-central-1", False).reason
    )
    assert mgr.consume_tokens("tenant-bank", 3000, 0.00001).allowed is True
    assert mgr.consume_tokens("tenant-bank", 2500, 0.00001).allowed is False


def test_checkpoint_2_flags_force_versions_and_canary_is_sticky() -> None:
    providers = {
        BASELINE.version: lab.ScriptedReleaseProvider({"Hello": output("BASELINE hello")}),
        CANDIDATE.version: lab.ScriptedReleaseProvider({"Hello": output("CANDIDATE hello")}),
    }
    gateway = lab.DeploymentGateway(BASELINE, CANDIDATE, manager(), config(50), providers)
    users = [f"user-{i}" for i in range(100)]
    canary_user = next(u for u in users if lab.DeploymentGateway.hash_user(u) < 50)
    baseline_user = next(u for u in users if lab.DeploymentGateway.hash_user(u) >= 50)

    first = gateway.route(request(canary_user, "Hello"))
    second = gateway.route(request(canary_user, "Hello"))
    assert first.status == "OK"
    assert first.served_by_version == second.served_by_version
    assert first.served_by_version == CANDIDATE.version
    assert gateway.route(request(baseline_user, "Hello")).served_by_version == BASELINE.version

    forced = lab.DeploymentGateway(
        BASELINE,
        CANDIDATE,
        manager(),
        config(0, {f"force_candidate:{baseline_user}": True}),
        providers,
    )
    forced_res = forced.route(request(baseline_user, "Hello"))
    assert forced_res.served_by_version == CANDIDATE.version
    assert forced_res.flag_applied == f"force_candidate:{baseline_user}"

    killed = lab.DeploymentGateway(
        BASELINE, CANDIDATE, manager(), config(100, {"kill_switch": True}), providers
    )
    assert killed.route(request(canary_user, "Hello")).status == "DISABLED_BY_FLAG"


def test_checkpoint_3_observed_errors_and_latency_trigger_rollback() -> None:
    providers = {
        BASELINE.version: lab.ScriptedReleaseProvider({"Normal": output("BASELINE ok")}),
        CANDIDATE.version: lab.ScriptedReleaseProvider(
            {"Crash": output("nope"), "Again": output("nope")}, [1, 2]
        ),
    }
    gateway = lab.DeploymentGateway(
        BASELINE,
        CANDIDATE,
        manager(),
        config(100, {}, lab.RollbackPolicy(min_samples=2, max_error_rate=0.25, max_p95_latency_ms=500)),
        providers,
    )
    assert gateway.route(request("u1", "Crash")).status == "ERROR_UPSTREAM"
    assert gateway.is_rolled_back is False
    assert gateway.route(request("u2", "Again")).status == "ERROR_UPSTREAM"
    assert gateway.is_rolled_back is True
    assert gateway.canary_percent == 0
    assert "Error rate" in str(gateway.rollback_reason)
    assert gateway.route(request("u3", "Normal")).served_by_version == BASELINE.version
    # A rolled-back candidate serves nobody, not even a user a flag put on it.
    gateway.config.flags["force_candidate:u4"] = True
    forced = gateway.route(request("u4", "Normal"))
    assert forced.served_by_version == BASELINE.version
    assert forced.flag_applied is None

    slow = lab.DeploymentGateway(
        BASELINE,
        CANDIDATE,
        manager(),
        config(100, {}, lab.RollbackPolicy(min_samples=2, max_error_rate=0.5, max_p95_latency_ms=400)),
        {
            BASELINE.version: lab.ScriptedReleaseProvider({"Slow": output("BASELINE ok")}),
            CANDIDATE.version: lab.ScriptedReleaseProvider(
                {"Slow1": output("slow one", 900), "Slow2": output("slow two", 880)}
            ),
        },
    )
    slow.route(request("s1", "Slow1"))
    assert slow.is_rolled_back is False
    slow.route(request("s2", "Slow2"))
    assert slow.is_rolled_back is True
    assert "p95" in str(slow.rollback_reason)


def test_mutation_missing_provider_fails_closed() -> None:
    tenants = manager()
    gateway = lab.DeploymentGateway(
        BASELINE,
        CANDIDATE,
        tenants,
        config(100),
        {BASELINE.version: lab.ScriptedReleaseProvider({"Hello": output("BASELINE hello")})},
    )
    res = gateway.route(request("u", "Hello"))
    assert res.status == "ERROR_UPSTREAM"
    assert "Success" not in res.response
    assert tenants.get_tenant("tenant-saas").tokens_consumed == 0


def test_checkpoint_1_a_failed_call_gives_the_quota_back() -> None:
    tenants = manager()
    provider = lab.ScriptedReleaseProvider({"Hello": output("hello")}, [1])
    gateway = lab.DeploymentGateway(
        BASELINE, CANDIDATE, tenants, config(0), {BASELINE.version: provider}
    )
    assert gateway.route(request("u1", "Hello")).status == "ERROR_UPSTREAM"
    tenant = tenants.get_tenant("tenant-saas")
    assert (tenant.tokens_consumed, tenant.total_cost_usd) == (0, 0.0)
    assert gateway.route(request("u1", "Hello")).status == "OK"
    assert tenants.get_tenant("tenant-saas").tokens_consumed == 100


def zdr_manager() -> Any:
    mgr = lab.TenantPolicyManager()
    mgr.register_tenant(
        lab.TenantDataPolicy(
            tenant_id="tenant-saas",
            monthly_token_quota=100_000,
            allowed_regions=["us-east-1"],
            zero_data_retention=True,
        )
    )
    return mgr


def test_checkpoint_1_zdr_tenant_never_reaches_a_release_without_it() -> None:
    mgr = zdr_manager()
    baseline = replace(BASELINE, zero_data_retention=False)
    candidate = replace(CANDIDATE, zero_data_retention=False)
    provider = lab.ScriptedReleaseProvider({"Hello": output("hello")})
    gateway = lab.DeploymentGateway(
        baseline,
        candidate,
        mgr,
        config(100),
        {baseline.version: provider, candidate.version: provider},
    )
    res = gateway.route(request("u1", "Hello"))
    assert res.status == "REJECTED_COMPLIANCE"
    assert "zero data retention" in res.response
    assert provider.calls == 0
    assert mgr.get_tenant("tenant-saas").tokens_consumed == 0


def test_checkpoint_2_a_tenant_the_canary_may_not_serve_stays_on_the_baseline() -> None:
    retaining = replace(CANDIDATE, zero_data_retention=False)
    canary = lab.ScriptedReleaseProvider({"Hello": output("CANDIDATE hello")})
    providers = {
        BASELINE.version: lab.ScriptedReleaseProvider({"Hello": output("BASELINE hello")}),
        retaining.version: canary,
    }
    # The policy decides which releases may serve the tenant, before the canary or a flag chooses.
    for flags in ({}, {"force_candidate:u1": True}):
        gateway = lab.DeploymentGateway(
            BASELINE, retaining, zdr_manager(), config(100, flags), providers
        )
        res = gateway.route(request("u1", "Hello"))
        assert res.status == "OK"
        assert res.served_by_version == BASELINE.version
        assert res.flag_applied is None
    assert canary.calls == 0
