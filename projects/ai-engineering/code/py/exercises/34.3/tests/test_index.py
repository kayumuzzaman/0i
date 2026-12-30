"""Tests for Exercise 34.3: Resumable Bulk Batch Job Scheduler."""

from __future__ import annotations

import math
from typing import Any

import pytest

from bookrun.target import load

ex_mod = load("index")


def no_sleep(_seconds: float) -> None:
    pass


def test_processes_batch_with_discount() -> None:
    records = [
        ex_mod.BulkRecord(id="rec-1", prompt="Triage ticket 1", tokens=100),
        ex_mod.BulkRecord(id="rec-2", prompt="Triage ticket 2", tokens=200),
        ex_mod.BulkRecord(id="rec-3", prompt="Triage ticket 3", tokens=300),
        ex_mod.BulkRecord(id="rec-4", prompt="Triage ticket 4", tokens=400),
    ]

    scheduler = ex_mod.BatchScheduler(0.00001, 2, 0.5)
    res = scheduler.process_batch(records)

    assert len(res.results) == 4
    assert set(res.checkpoint.completed_ids) == {
        "rec-1",
        "rec-2",
        "rec-3",
        "rec-4",
    }
    assert res.checkpoint.tokens_processed == 1000
    assert math.isclose(res.checkpoint.total_cost_usd, 0.005)


def test_handles_transient_retries_and_failures() -> None:
    records = [
        ex_mod.BulkRecord(id="rec-1", prompt="Triage ticket 1", tokens=100),
        ex_mod.BulkRecord(id="rec-2", prompt="Triage ticket 2", tokens=200),
        ex_mod.BulkRecord(id="rec-3", prompt="Triage ticket 3", tokens=300),
    ]

    scheduler = ex_mod.BatchScheduler(0.00001, 2, 0.5, sleep=no_sleep)
    errors = {"rec-2": 1, "rec-3": 3}
    res = scheduler.process_batch(records, errors)

    r2 = next(r for r in res.results if r.id == "rec-2")
    assert r2.status == "COMPLETED"
    assert r2.retries == 1

    r3 = next(r for r in res.results if r.id == "rec-3")
    assert r3.status == "FAILED"
    assert "rec-3" in res.checkpoint.failed_ids


def test_resumes_from_checkpoint() -> None:
    records = [
        ex_mod.BulkRecord(id="rec-1", prompt="Triage ticket 1", tokens=100),
        ex_mod.BulkRecord(id="rec-2", prompt="Triage ticket 2", tokens=200),
        ex_mod.BulkRecord(id="rec-3", prompt="Triage ticket 3", tokens=300),
        ex_mod.BulkRecord(id="rec-4", prompt="Triage ticket 4", tokens=400),
    ]

    scheduler = ex_mod.BatchScheduler(0.00001, 2, 0.5)
    initial_checkpoint = ex_mod.BatchCheckpoint(
        completed_ids=["rec-1", "rec-2"],
        failed_ids=[],
        total_cost_usd=0.0015,
        tokens_processed=300,
    )

    res = scheduler.process_batch(records, None, initial_checkpoint)
    assert len(res.results) == 2
    assert [r.id for r in res.results] == ["rec-3", "rec-4"]
    assert set(res.checkpoint.completed_ids) == {
        "rec-1",
        "rec-2",
        "rec-3",
        "rec-4",
    }
    assert res.checkpoint.tokens_processed == 1000
    assert math.isclose(res.checkpoint.total_cost_usd, 0.005)


def test_saves_the_checkpoint_after_each_record_so_a_crash_loses_nothing() -> None:
    records = [
        ex_mod.BulkRecord(id=f"rec-{i}", prompt=f"Triage ticket {i}", tokens=100) for i in range(1, 4)
    ]
    saved: list[Any] = []

    def crash(_seconds: float) -> None:
        raise ConnectionError("the machine went away")

    # rec-3 needs a retry, and the job dies in the wait before it.
    with pytest.raises(ConnectionError):
        ex_mod.BatchScheduler(0.00001, 2, 0.5, sleep=crash).process_batch(
            records, {"rec-3": 1}, save_checkpoint=saved.append
        )
    assert [c.completed_ids for c in saved] == [["rec-1"], ["rec-1", "rec-2"]]

    res = ex_mod.BatchScheduler(0.00001, 2, 0.5).process_batch(records, None, saved[-1])
    assert [r.id for r in res.results] == ["rec-3"]
    assert res.checkpoint.tokens_processed == 300


def test_a_failed_record_that_succeeds_later_is_no_longer_failed() -> None:
    records = [ex_mod.BulkRecord(id="rec-1", prompt="Triage ticket 1", tokens=100)]
    scheduler = ex_mod.BatchScheduler(0.00001, 1, 0.5, sleep=no_sleep)
    first = scheduler.process_batch(records, {"rec-1": 9})
    assert first.checkpoint.failed_ids == ["rec-1"]
    second = scheduler.process_batch(records, None, first.checkpoint)
    assert second.checkpoint.completed_ids == ["rec-1"]
    assert second.checkpoint.failed_ids == []


def test_waits_before_each_retry_with_full_jitter() -> None:
    waits: list[float] = []
    scheduler = ex_mod.BatchScheduler(
        0.00001,
        3,
        0.5,
        sleep=waits.append,
        random_fn=lambda: 0.5,
        base_delay_ms=100,
        max_delay_ms=300,
    )
    res = scheduler.process_batch(
        [ex_mod.BulkRecord(id="rec-1", prompt="Triage ticket 1", tokens=100)], {"rec-1": 9}
    )
    # Half of 100, 200 and then 400 capped at 300, in seconds. No wait after the last try.
    assert waits == [0.05, 0.1, 0.15]
    assert res.results[0].status == "FAILED"
    assert res.results[0].retries == 3
