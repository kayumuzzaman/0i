"""Offline test for Project G's distillation excerpt (no model, no key)."""

import runpy
from pathlib import Path

_service = runpy.run_path(str(Path(__file__).with_name("service.py")))
DistilAndServeService = _service["DistilAndServeService"]


def test_combines_task_loss_and_scaled_kl_loss():
    service = DistilAndServeService()
    report = service.compute_distillation_loss([0, 1, 2], [2, 1, 0], 2)
    assert 0.0 <= report["loss"] < float("inf")
    assert report["scaled_kl_loss"] >= 0.0
    expected = 0.5 * report["task_loss"] + 0.5 * report["scaled_kl_loss"]
    assert abs(report["loss"] - expected) < 1e-9


def test_task_loss_is_finite_for_a_tiny_probability():
    service = DistilAndServeService()
    report = service.compute_distillation_loss([10, -10], [-10, 10], 0)
    assert report["task_loss"] > 0.0


def test_a_finished_request_leaves_the_batch_so_step_ends():
    service = DistilAndServeService()
    service.waiting_queue += [
        {"id": "short", "prompt": "hi", "max_tokens": 1},
        {"id": "long", "prompt": "hi", "max_tokens": 3},
    ]
    running: list[list[str]] = []
    more = True
    while more and len(running) < 10:
        more = service.step()
        running.append([req.id for req in service.running_queue])
    assert running == [["long"], ["long"], []]
    assert len(service.completed_requests) == 2
