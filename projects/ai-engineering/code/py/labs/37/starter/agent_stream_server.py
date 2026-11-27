"""Lab 37 Starter: resumable streaming agent server and front-end seam.

Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

StreamEventType = Literal[
    "text-delta",
    "tool-call",
    "approval-required",
    "tool-result",
    "steering-injected",
    "finish",
]
SessionStatus = Literal["ACTIVE", "WAITING_APPROVAL", "FINISHED"]


@dataclass
class StreamEvent:
    id: int
    type: StreamEventType
    payload: dict[str, Any]
    timestamp_ms: int


class AgentStreamSession:
    def __init__(self, session_id: str) -> None:
        self.session_id = session_id
        self.status: SessionStatus = "ACTIVE"
        self.pending_approval_call_id: str | None = None

    def emit(
        self, event_type: StreamEventType, payload: dict[str, Any], now_ms: int = 0
    ) -> StreamEvent:
        raise NotImplementedError

    def get_events_after(self, cursor: int) -> list[StreamEvent]:
        raise NotImplementedError

    def format_sse(self, event: StreamEvent) -> str:
        raise NotImplementedError

    formatSse = format_sse

    def resolve_approval(
        self, call_id: str, approved: bool, feedback: str | None = None, now_ms: int = 0
    ) -> StreamEvent:
        raise NotImplementedError

    def inject_steering(self, instruction: str, now_ms: int = 0) -> StreamEvent:
        raise NotImplementedError


@dataclass
class CursorPage:
    events: list[StreamEvent]
    next_cursor: int
    dropped: int
    truncated: bool


class EventRingBuffer:
    def __init__(self, capacity: int = 1000) -> None:
        self.capacity = capacity
        self.evicted = 0

    def publish(
        self, event_type: StreamEventType, payload: dict[str, Any], now_ms: int = 0
    ) -> StreamEvent:
        raise NotImplementedError

    def latest_cursor(self) -> int:
        raise NotImplementedError

    def oldest_id(self) -> int:
        raise NotImplementedError

    def request(self, cursor: int, limit: int = 50) -> CursorPage:
        raise NotImplementedError

    @staticmethod
    def format_sse(event: StreamEvent) -> str:
        raise NotImplementedError


class StreamServer:
    def __init__(self, capacity: int = 1000) -> None:
        self.buffer = EventRingBuffer(capacity)

    def publish(
        self, event_type: StreamEventType, payload: dict[str, Any], now_ms: int = 0
    ) -> StreamEvent:
        raise NotImplementedError

    def stream_text(self, chunks: list[str], now_ms: int = 0) -> None:
        raise NotImplementedError

    def get_events(self, cursor: int, limit: int = 50) -> CursorPage:
        raise NotImplementedError

    def frames(self, cursor: int, limit: int = 50) -> list[str]:
        raise NotImplementedError


@dataclass
class ParsedFrame:
    id: int
    type: StreamEventType
    payload: dict[str, Any]


def parse_sse(frame: str) -> ParsedFrame:
    raise NotImplementedError


parseSse = parse_sse


class StreamClient:
    def __init__(self, server: StreamServer) -> None:
        self.server = server
        self.last_cursor = 0
        self.gap_detected = False

    def pull(self, limit: int = 50) -> list[ParsedFrame]:
        raise NotImplementedError

    def message_text(self) -> str:
        raise NotImplementedError

    messageText = message_text

    def frame_count(self) -> int:
        raise NotImplementedError

    frameCount = frame_count
