"""Exercise 37.2 Solution: Resumable Stream Buffer with Cursor Tracking & Replay."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class BufferedStreamEvent:
    turn_id: str
    event_id: int
    type: str
    payload: dict[str, Any]
    timestamp_ms: int


@dataclass
class TurnSummary:
    event_count: int
    first_event_id: int
    last_event_id: int


class ResumableStreamBuffer:
    def __init__(self) -> None:
        self._events: list[BufferedStreamEvent] = []

    def append(
        self,
        turn_id: str,
        event_id: int,
        event_type: str,
        payload: dict[str, Any],
        timestamp_ms: int = 0,
    ) -> BufferedStreamEvent:
        item = BufferedStreamEvent(
            turn_id=turn_id,
            event_id=event_id,
            type=event_type,
            payload=payload,
            timestamp_ms=timestamp_ms,
        )
        self._events.append(item)
        return item

    def replay(self, turn_id: str, after_event_id: int) -> list[BufferedStreamEvent]:
        return [
            e
            for e in self._events
            if e.turn_id == turn_id and e.event_id > after_event_id
        ]

    def prune(self, max_age_ms: int, now_ms: int) -> int:
        cutoff = now_ms - max_age_ms
        initial_len = len(self._events)
        self._events = [e for e in self._events if e.timestamp_ms >= cutoff]
        return initial_len - len(self._events)

    def get_turn_summary(self, turn_id: str) -> TurnSummary | None:
        turn_events = [e for e in self._events if e.turn_id == turn_id]
        if not turn_events:
            return None

        return TurnSummary(
            event_count=len(turn_events),
            first_event_id=turn_events[0].event_id,
            last_event_id=turn_events[-1].event_id,
        )
