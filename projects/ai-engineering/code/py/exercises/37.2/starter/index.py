"""Exercise 37.2 Starter: Resumable Stream Buffer with Cursor Tracking & Replay."""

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
    def append(
        self,
        turn_id: str,
        event_id: int,
        event_type: str,
        payload: dict[str, Any],
        timestamp_ms: int = 0,
    ) -> BufferedStreamEvent:
        # TODO: Append event to buffer
        return BufferedStreamEvent(
            turn_id="",
            event_id=0,
            type="",
            payload={},
            timestamp_ms=0,
        )

    def replay(self, turn_id: str, after_event_id: int) -> list[BufferedStreamEvent]:
        # TODO: Return events matching turn_id with event_id > after_event_id
        return []

    def prune(self, max_age_ms: int, now_ms: int) -> int:
        # TODO: Remove events older than (now_ms - max_age_ms) and return pruned count
        return 0

    def get_turn_summary(self, turn_id: str) -> TurnSummary | None:
        # TODO: Return count and id bounds for turn
        return None
