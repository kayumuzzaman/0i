"""Tests for Exercise 37.2: Resumable Stream Buffer with Cursor Tracking & Replay."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_appends_events_and_summarizes_turn() -> None:
    buffer = ex_mod.ResumableStreamBuffer()
    buffer.append("turn-1", 1, "text-delta", {"text": "Hello"}, 100)
    buffer.append("turn-1", 2, "tool-call", {"name": "search"}, 150)
    buffer.append("turn-1", 3, "finish", {}, 200)

    summary = buffer.get_turn_summary("turn-1")
    assert summary is not None
    assert summary.event_count == 3
    assert summary.first_event_id == 1
    assert summary.last_event_id == 3


def test_replays_events_strictly_after_cursor() -> None:
    buffer = ex_mod.ResumableStreamBuffer()
    buffer.append("turn-A", 1, "text-delta", {"text": "Part 1"}, 10)
    buffer.append("turn-A", 2, "text-delta", {"text": "Part 2"}, 20)
    buffer.append("turn-A", 3, "text-delta", {"text": "Part 3"}, 30)
    buffer.append("turn-B", 1, "text-delta", {"text": "Other turn"}, 40)

    replayed = buffer.replay("turn-A", 1)
    assert len(replayed) == 2
    assert replayed[0].event_id == 2
    assert replayed[1].event_id == 3
    assert replayed[0].turn_id == "turn-A"


def test_prunes_expired_events() -> None:
    buffer = ex_mod.ResumableStreamBuffer()
    buffer.append("turn-1", 1, "text", {}, 1_000)
    buffer.append("turn-1", 2, "text", {}, 2_000)
    buffer.append("turn-2", 1, "text", {}, 5_000)

    pruned = buffer.prune(2_000, 5_000)
    assert pruned == 2

    remaining = buffer.replay("turn-2", 0)
    assert len(remaining) == 1
    assert remaining[0].timestamp_ms == 5_000
