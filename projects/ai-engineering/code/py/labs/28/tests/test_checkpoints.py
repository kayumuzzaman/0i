"""Lab 28 Checkpoint Tests (Python).

Mirrors code/ts/labs/28/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

from bookrun.target import load

lab_mod = load("scheduler")


def test_checkpoint_1_dynamically_schedules_continuous_batching_iterations() -> None:
    scheduler = lab_mod.BatchedInferenceScheduler(16, 64, 48)

    scheduler.add_request({
        "id": "req_a",
        "promptTokens": 32,
        "maxNewTokens": 3,
        "arrivalTimestamp": 0,
    })
    scheduler.add_request({
        "id": "req_b",
        "promptTokens": 16,
        "maxNewTokens": 2,
        "arrivalTimestamp": 0,
    })
    scheduler.add_request({
        "id": "req_c",
        "promptTokens": 48,
        "maxNewTokens": 3,
        "arrivalTimestamp": 0,
    })

    res1 = scheduler.step(10)
    assert res1["scheduledPrefills"] == ["req_a", "req_b"]
    assert res1["scheduledDecodes"] == []
    assert scheduler.get_request_phase("req_a") == "DECODE"
    assert scheduler.get_request_phase("req_b") == "DECODE"
    assert scheduler.get_request_phase("req_c") == "WAITING"

    res2 = scheduler.step(20)
    assert res2["scheduledDecodes"] == ["req_a", "req_b"]
    assert res2["completed"] == ["req_b"]
    assert scheduler.get_request_phase("req_b") == "COMPLETED"

    res3 = scheduler.step(30)
    assert res3["scheduledDecodes"] == ["req_a"]
    assert res3["completed"] == ["req_a"]
    assert scheduler.get_request_phase("req_a") == "COMPLETED"

    res4 = scheduler.step(40)
    assert res4["scheduledPrefills"] == ["req_c"]
    assert scheduler.get_request_phase("req_c") == "DECODE"


def test_checkpoint_2_manages_paged_attention_logical_to_physical_block_tables() -> None:
    scheduler = lab_mod.BatchedInferenceScheduler(16, 5, 64)
    assert scheduler.get_free_block_count() == 5

    scheduler.add_request({
        "id": "req_1",
        "promptTokens": 32,
        "maxNewTokens": 3,
        "arrivalTimestamp": 0,
    })
    scheduler.add_request({
        "id": "req_2",
        "promptTokens": 16,
        "maxNewTokens": 2,
        "arrivalTimestamp": 0,
    })

    scheduler.step(10)
    assert scheduler.get_block_table("req_1") == [0, 1]
    assert scheduler.get_block_table("req_2") == [2]
    assert scheduler.get_free_block_count() == 2

    res = scheduler.step(20)
    assert res["completed"] == ["req_2"]
    assert scheduler.get_block_table("req_1") == [0, 1, 3]
    assert scheduler.get_free_block_count() == 2

    scheduler.step(30)
    assert scheduler.get_request_phase("req_1") == "COMPLETED"
    assert scheduler.get_free_block_count() == 5


def test_checkpoint_3_tracks_ttft_tpot_and_throughput_metrics() -> None:
    scheduler = lab_mod.BatchedInferenceScheduler(16, 64, 128)

    scheduler.add_request({
        "id": "req_alpha",
        "promptTokens": 16,
        "maxNewTokens": 4,
        "arrivalTimestamp": 0,
    })
    scheduler.add_request({
        "id": "req_beta",
        "promptTokens": 16,
        "maxNewTokens": 3,
        "arrivalTimestamp": 10,
    })

    # A token leaves at every step: beta at 20, 30, 40 (2 gaps), alpha at 20 to 50 (3 gaps).
    scheduler.step(20)
    scheduler.step(30)
    scheduler.step(40)
    scheduler.step(50)

    completed = scheduler.get_completed_requests()
    assert len(completed) == 2

    alpha = next(r for r in completed if r["id"] == "req_alpha")
    assert alpha["ttft"] == 20
    assert alpha["tpot"] == 10

    beta = next(r for r in completed if r["id"] == "req_beta")
    assert beta["ttft"] == 10
    assert beta["tpot"] == 10

    metrics = scheduler.get_engine_metrics()
    assert metrics["meanTtft"] == 15
    assert metrics["meanTpot"] == 10
    assert metrics["throughput"] > 0


def test_checkpoint_3_counts_the_prefill_token() -> None:
    scheduler = lab_mod.BatchedInferenceScheduler(16, 64, 128)
    for name, tokens in (("one", 1), ("two", 2)):
        scheduler.add_request(
            {"id": name, "promptTokens": 16, "maxNewTokens": tokens, "arrivalTimestamp": 0}
        )

    # The prefill gives each request its first token, and "one" needs no more.
    first = scheduler.step(20)
    assert first["scheduledPrefills"] == ["one", "two"]
    assert first["completed"] == ["one"]
    assert scheduler.get_request_phase("one") == "COMPLETED"
    assert scheduler.get_free_block_count() == 63

    second = scheduler.step(30)
    assert second["scheduledDecodes"] == ["two"]
    assert second["completed"] == ["two"]

    # One token has no gap between tokens, so only "two" counts in the mean TPOT.
    assert scheduler.get_completed_requests() == [
        {"id": "one", "ttft": 20, "tpot": 0},
        {"id": "two", "ttft": 20, "tpot": 10},
    ]
    assert scheduler.get_engine_metrics()["meanTpot"] == 10


def test_checkpoint_4_loopback_inference_server_computes_metrics() -> None:
    import json
    import urllib.request

    server = lab_mod.LocalInferenceServer(16, 64, 128)
    port = server.listen()
    assert port > 0
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as res:
            assert res.status == 200
            assert json.loads(res.read())["status"] == "ok"

        requests = [
            {"id": "srv_a", "promptTokens": 16, "maxNewTokens": 3, "arrivalTimestamp": 0},
            {"id": "srv_b", "promptTokens": 16, "maxNewTokens": 2, "arrivalTimestamp": 0},
        ]
        payload = json.dumps({"requests": requests}).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/generate",
            data=payload,
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as res:
            assert res.status == 200
            data = json.loads(res.read())
        assert len(data["completed"]) == 2
        assert data["metrics"]["meanTtft"] > 0
        assert data["metrics"]["meanTpot"] > 0
        assert data["metrics"]["throughput"] > 0
        assert data["metrics"]["freeBlocks"] == 64
    finally:
        server.close()


def test_checkpoint_5_dispatcher_is_deterministic() -> None:
    requests = [
        {"id": "d_a", "promptTokens": 16, "maxNewTokens": 3, "arrivalTimestamp": 0},
        {"id": "d_b", "promptTokens": 32, "maxNewTokens": 1, "arrivalTimestamp": 0},
    ]
    one = lab_mod.LocalInferenceServer(16, 64, 128).handle("POST", "/generate", {"requests": requests})
    two = lab_mod.LocalInferenceServer(16, 64, 128).handle("POST", "/generate", {"requests": requests})
    assert one == two
    assert lab_mod.LocalInferenceServer().handle("POST", "/generate", {})["status"] == 400
