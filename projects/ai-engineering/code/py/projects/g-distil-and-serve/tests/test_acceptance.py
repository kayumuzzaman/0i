"""Project G Acceptance Tests: Distilling and Serving."""

from __future__ import annotations

from bookrun.target import load

service_mod = load("service")


def test_distillation_pipeline_training() -> None:
    service = service_mod.DistilAndServeService(vocab_size=4, hidden_dim=4)

    # 1. Loss calculation validation
    student_logits = [1.2, -0.5, 2.1, 0.4]
    teacher_logits = [2.0, -1.0, 3.5, 0.1]
    target = 2
    loss_res = service.compute_distillation_loss(
        student_logits, teacher_logits, target, 2.0, 0.5
    )

    assert loss_res["loss"] > 0
    assert loss_res["task_loss"] > 0
    assert loss_res["kl_loss"] >= 0
    assert loss_res["scaled_kl_loss"] >= 0

    # 2. Distillation training with student weight convergence across steps
    dataset = [
      {"input": [0], "target": 0, "teacher_logits": [3.5, 0.1, 0.1, 0.1]},
      {"input": [1], "target": 1, "teacher_logits": [0.1, 3.5, 0.1, 0.1]},
      {"input": [2], "target": 2, "teacher_logits": [0.1, 0.1, 3.5, 0.1]},
      {"input": [3], "target": 3, "teacher_logits": [0.1, 0.1, 0.1, 3.5]},
    ]

    train_res = service.train_student(dataset, steps=30, learning_rate=0.5, temperature=2.0, alpha=0.5)
    assert train_res["steps"] == 30
    assert len(train_res["loss_history"]) == 30
    assert train_res["final_loss"] < train_res["initial_loss"] * 0.7
    assert train_res["converged"] is True


def test_serves_distilled_model_endpoint() -> None:
    service = service_mod.DistilAndServeService(
        vocab_size=16, hidden_dim=8, total_blocks=16, block_size=4
    )

    result = service.serve_request("Distill knowledge into small edge model", max_tokens=8)

    assert result["tokens_generated"] == 8
    assert len(result["tokens"]) == 8
    assert isinstance(result["text"], str)
    assert len(result["text"]) > 0
    assert result["blocks_used"] > 0
    assert result["ttft_ms"] < 50
    assert result["tpot_ms"] > 0
    # Blocks must be freed back to pool on request completion
    assert service.block_manager.allocated_blocks_count == 0


def test_continuous_batching_concurrency() -> None:
    # Constrained capacity: 8 total blocks of 4 tokens each (32 tokens max pool)
    service = service_mod.DistilAndServeService(total_blocks=8, block_size=4)

    requests = [
        {"id": "req_alpha", "prompt": "Distillation training", "max_tokens": 6},
        {"id": "req_beta", "prompt": "Continuous batching decode", "max_tokens": 5},
        {"id": "req_gamma", "prompt": "Paged KV cache block scheduler", "max_tokens": 6},
        {"id": "req_delta", "prompt": "Measure latency and TTFT metrics", "max_tokens": 4},
    ]

    for req in requests:
        service.add_request(req)

    # Step scheduler to completion and monitor memory bounds at every iteration
    while service.step():
        assert service.block_manager.allocated_blocks_count <= 8

    # All requests must complete without starvation
    assert len(service.completed_requests) == 4
    for completed in service.completed_requests:
        assert completed["tokens_generated"] > 0

    # Verify continuous batching concurrency: multiple requests were active together
    multi_active_steps = [
        h for h in service.execution_history if h["running_count"] > 1
    ]
    assert len(multi_active_steps) > 0

    # All blocks safely returned
    assert service.block_manager.allocated_blocks_count == 0


def test_continuous_batching_concurrency_with_a_tight_pool() -> None:
    import pytest

    # Two requests that each need the whole pool of 3 blocks before they end.
    service = service_mod.DistilAndServeService(total_blocks=3, block_size=4)
    service.add_request({"id": "older", "prompt": [1], "max_tokens": 11})
    service.add_request({"id": "younger", "prompt": [2], "max_tokens": 11})
    results = service.process_all()
    # The younger request gives its blocks back, so the older one always moves on.
    assert [r["id"] for r in results] == ["older", "younger"]
    assert [r["tokens_generated"] for r in results] == [11, 11]
    assert service.block_manager.allocated_blocks_count == 0

    # A request that does not fit in the whole pool would wait for ever, so it is refused.
    with pytest.raises(ValueError, match="3 blocks"):
        service.add_request({"id": "too-big", "prompt": [1], "max_tokens": 12})
    assert service.process_all() == results


def test_tracks_ttft_and_throughput() -> None:
    service = service_mod.DistilAndServeService()

    benchmark_batch = [
        {"id": "bench_1", "prompt": "Compute token prompt 1", "max_tokens": 5},
        {"id": "bench_2", "prompt": "Compute token prompt 2", "max_tokens": 5},
        {"id": "bench_3", "prompt": "Compute token prompt 3", "max_tokens": 5},
    ]

    result = service.benchmark(benchmark_batch)

    assert result["completed_requests"] == 3
    assert result["total_tokens"] == 15
    assert result["throughput_tokens_per_sec"] > 0
    assert result["mean_ttft_ms"] < 50
    assert result["mean_tpot_ms"] > 0

    for req in result["requests"]:
        assert req["ttft_ms"] < 50
        assert req["tpot_ms"] > 0
        assert req["tokens_generated"] == 5

    # TTFT includes the computation of the first token. With one token that is nearly the
    # whole latency, also for a model that is slow because it is large.
    large = service_mod.DistilAndServeService(vocab_size=2000, hidden_dim=100)
    single = large.serve_request("one", 1)
    assert single["ttft_ms"] > single["total_latency_ms"] / 2


def test_training_tracking_and_recorded_provider() -> None:
    import pytest

    inputs = [[0], [1], [2], [3]]
    targets = [0, 1, 2, 3]
    recorded = [
        {"request": inp, "logits": [3.5 if v == i else 0.1 for v in range(4)]}
        for i, inp in enumerate(inputs)
    ]
    provider = service_mod.RecordedTeacherProvider("teacher-kestrel-2026-11-01", recorded)
    tracker = service_mod.ExperimentTracker()
    service = service_mod.DistilAndServeService(vocab_size=4, hidden_dim=4)

    out = service_mod.train_with_tracking(service, inputs, targets, provider, tracker, 30, 0.5)
    assert out["train"]["converged"] is True
    assert len(tracker.get_runs()) == 1
    assert tracker.get_run(out["run"]["run_id"]) == out["run"]
    assert out["run"]["config"]["teacherRevision"] == "teacher-kestrel-2026-11-01"
    assert len(out["run"]["artifact_hash"]) == 16
    assert out["run"]["artifact_hash"] != service_mod.DistilAndServeService(
        vocab_size=4, hidden_dim=4
    ).artifact_hash()
    assert out["run"]["final_loss"] < out["run"]["initial_loss"]

    service2 = service_mod.DistilAndServeService(vocab_size=4, hidden_dim=4)
    again = service_mod.train_with_tracking(
        service2, inputs, targets, provider, service_mod.ExperimentTracker(), 30, 0.5
    )
    assert again["run"]["artifact_hash"] == out["run"]["artifact_hash"]

    with pytest.raises(RuntimeError, match="No recorded teacher response"):
        provider.complete([9])
