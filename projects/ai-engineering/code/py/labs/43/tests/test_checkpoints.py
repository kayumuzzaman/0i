"""Lab 43 Checkpoint Tests."""

from bookrun.target import load

lab = load("lore_operations_canary")


def test_checkpoint_1_tracks_tenant_quota() -> None:
    mgr = lab.LoreOperationsCanary()
    mgr.configure_tenant(
        lab.TenantConfig(
            tenant_id="tenant_dev",
            monthly_quota=4000,
            token_rate_per_1k=0.002,
            allowed_providers=["ollama", "mistral"],
        )
    )

    res1 = mgr.record_usage("tenant_dev", 1500)
    assert res1["allowed"] is True
    assert res1["tokens_used"] == 1500
    assert res1["remaining_tokens"] == 2500
    assert res1["total_cost_usd"] == 0.003

    res2 = mgr.record_usage("tenant_dev", 2000)
    assert res2["allowed"] is True
    assert res2["tokens_used"] == 3500
    assert res2["remaining_tokens"] == 500
    assert res2["total_cost_usd"] == 0.007

    # Over-quota rejected
    res3 = mgr.record_usage("tenant_dev", 1000)
    assert res3["allowed"] is False
    assert res3["remaining_tokens"] == 500


def test_checkpoint_2_routes_traffic_canary() -> None:
    mgr = lab.LoreOperationsCanary()
    mgr.configure_tenant(
        lab.TenantConfig(
            tenant_id="tenant_corp",
            monthly_quota=10000,
            token_rate_per_1k=0.001,
            allowed_providers=["local_ollama"],
        )
    )

    mgr.configure_canary("model-v1", "model-v2-canary", 25)

    # Unapproved provider rejected
    bad_prov = mgr.route_request("tenant_corp", 10, "unapproved_cloud")
    assert bad_prov["allowed"] is False
    assert "not allowed" in bad_prov.get("reason", "")

    # Canary routing (< 25)
    canary_turn = mgr.route_request("tenant_corp", 15, "local_ollama")
    assert canary_turn["allowed"] is True
    assert canary_turn["model"] == "model-v2-canary"
    assert canary_turn["is_canary"] is True

    # Primary routing (>= 25)
    primary_turn = mgr.route_request("tenant_corp", 35, "local_ollama")
    assert primary_turn["allowed"] is True
    assert primary_turn["model"] == "model-v1"
    assert primary_turn["is_canary"] is False


def test_checkpoint_3_trips_circuit_breaker() -> None:
    mgr = lab.LoreOperationsCanary()
    mgr.configure_tenant(
        lab.TenantConfig(
            tenant_id="tenant_beta",
            monthly_quota=10000,
            token_rate_per_1k=0.001,
            allowed_providers=["local_ollama"],
        )
    )
    mgr.configure_canary("model-v1", "model-v2-canary", 50, 3)

    assert mgr.is_tripped() is False

    mgr.record_canary_outcome(False)
    mgr.record_canary_outcome(False)
    assert mgr.is_tripped() is False

    mgr.record_canary_outcome(False)
    assert mgr.is_tripped() is True

    # After rollback, even hash 10 routes to primary
    route_after = mgr.route_request("tenant_beta", 10, "local_ollama")
    assert route_after["model"] == "model-v1"
    assert route_after["is_canary"] is False
