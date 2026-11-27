"""Tests for Lab 37: resumable streaming agent server & front-end seam."""

from __future__ import annotations

import pytest

from bookrun.target import load

lab = load("agent_stream_server")


def test_checkpoint_1_sse_approval_gates_and_steering() -> None:
    session = lab.AgentStreamSession("s1")
    delta = session.emit("text-delta", {"delta": "Hello"}, 10)
    frame = session.format_sse(delta)
    assert frame == 'id: 1\nevent: text-delta\ndata: {"delta":"Hello"}\n\n'
    parsed = lab.parse_sse(frame)
    assert (parsed.id, parsed.type, parsed.payload) == (1, "text-delta", {"delta": "Hello"})
    assert len(session.get_events_after(0)) == 1
    assert len(session.get_events_after(1)) == 0

    session.emit("tool-call", {"callId": "c1", "name": "refund"}, 20)
    assert session.emit("approval-required", {"callId": "c1"}, 30).id == 3
    assert session.status == "WAITING_APPROVAL"
    with pytest.raises(ValueError, match="No pending approval"):
        session.resolve_approval("wrong", True)

    steering = session.inject_steering("only small refunds", 40)
    assert steering.payload["instruction"] == "only small refunds"
    result = session.resolve_approval("c1", False, "too risky", 50)
    assert result.payload["status"] == "REJECTED"
    assert session.status == "ACTIVE"
    assert session.pending_approval_call_id is None


def test_checkpoint_2_cursor_replay_without_duplicates() -> None:
    server = lab.StreamServer()
    server.stream_text(["Hel", "lo", " wor", "ld"], 100)
    assert server.buffer.latest_cursor() == 5

    client = lab.StreamClient(server)
    assert len(client.pull(2)) == 2
    assert client.last_cursor == 2
    assert client.message_text() == "Hello"

    server.publish("text-delta", {"delta": "!"}, 200)
    resumed = client.pull()
    assert [f.id for f in resumed] == [3, 4, 5, 6]
    assert client.last_cursor == 6
    assert client.message_text() == "Hello world!"
    assert client.gap_detected is False

    assert client.pull() == []
    assert client.frame_count() == 6


def test_checkpoint_3_eviction_and_pagination_are_reported() -> None:
    server = lab.StreamServer(4)
    for i in range(1, 11):
        server.publish("text-delta", {"delta": str(i)})
    assert server.buffer.evicted == 6
    assert server.buffer.oldest_id() == 7

    page = server.get_events(0, 2)
    assert [e.id for e in page.events] == [7, 8]
    assert page.next_cursor == 8
    assert page.dropped == 6
    assert page.truncated is True

    client = lab.StreamClient(server)
    client.pull(2)
    assert client.gap_detected is True
    assert len(server.frames(0, 2)) == 2


def test_mutation_malformed_sse_has_no_phantom_text() -> None:
    with pytest.raises(ValueError, match="malformed SSE"):
        lab.parse_sse("id: nope\nevent: text-delta\ndata: {}\n\n")
    client = lab.StreamClient(lab.StreamServer())
    assert client.pull() == []
    assert client.message_text() == ""
