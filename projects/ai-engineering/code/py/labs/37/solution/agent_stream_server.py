"""Lab 37 Solution: resumable streaming agent server and front-end seam.

A bounded event ring, cursor-based replay, real SSE framing and a client that
reconstructs streamed messages are implemented locally in both directions. The
page documents the remaining boundary: a hosted React UI, Postgres-backed
buffer and Slack/Teams channel adapters are external seams a production build
plugs in; the protocol logic here is not a mock.
"""

from __future__ import annotations

import json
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
        self._events: list[StreamEvent] = []
        self._next_event_id = 1

    def emit(
        self,
        event_type: StreamEventType,
        payload: dict[str, Any],
        now_ms: int = 0,
    ) -> StreamEvent:
        event = StreamEvent(
            id=self._next_event_id,
            type=event_type,
            payload=payload,
            timestamp_ms=now_ms,
        )
        self._next_event_id += 1
        self._events.append(event)
        if event_type == "approval-required":
            self.status = "WAITING_APPROVAL"
            call_id = payload.get("callId") or payload.get("call_id")
            self.pending_approval_call_id = str(call_id) if call_id else None
        elif event_type == "finish":
            self.status = "FINISHED"
        return event

    def get_events_after(self, cursor: int) -> list[StreamEvent]:
        return [e for e in self._events if e.id > cursor]

    def format_sse(self, event: StreamEvent) -> str:
        data = json.dumps(event.payload, separators=(",", ":"))
        return f"id: {event.id}\nevent: {event.type}\ndata: {data}\n\n"

    # camelCase aliases used by the chapter.
    formatSse = format_sse

    def resolve_approval(
        self,
        call_id: str,
        approved: bool,
        feedback: str | None = None,
        now_ms: int = 0,
    ) -> StreamEvent:
        if (
            self.status != "WAITING_APPROVAL"
            or self.pending_approval_call_id != call_id
        ):
            raise ValueError(f"No pending approval matching callId: {call_id}")
        self.pending_approval_call_id = None
        self.status = "ACTIVE"
        if approved:
            return self.emit(
                "tool-result",
                {"callId": call_id, "status": "APPROVED", "feedback": feedback},
                now_ms,
            )
        return self.emit(
            "tool-result",
            {
                "callId": call_id,
                "status": "REJECTED",
                "reason": feedback or "User denied tool execution",
            },
            now_ms,
        )

    def inject_steering(self, instruction: str, now_ms: int = 0) -> StreamEvent:
        return self.emit("steering-injected", {"instruction": instruction}, now_ms)


@dataclass
class CursorPage:
    events: list[StreamEvent]
    next_cursor: int
    dropped: int
    truncated: bool

    @property
    def nextCursor(self) -> int:
        return self.next_cursor


class EventRingBuffer:
    def __init__(self, capacity: int = 1000) -> None:
        if capacity < 1:
            raise ValueError("capacity must be positive")
        self.capacity = capacity
        self._events: list[StreamEvent] = []
        self._next_id = 1
        self.evicted = 0

    def publish(
        self,
        event_type: StreamEventType,
        payload: dict[str, Any],
        now_ms: int = 0,
    ) -> StreamEvent:
        event = StreamEvent(
            id=self._next_id,
            type=event_type,
            payload=payload,
            timestamp_ms=now_ms,
        )
        self._next_id += 1
        self._events.append(event)
        if len(self._events) > self.capacity:
            self._events.pop(0)
            self.evicted += 1
        return event

    def latest_cursor(self) -> int:
        return self._next_id - 1

    def oldest_id(self) -> int:
        return self._events[0].id if self._events else self._next_id

    def request(self, cursor: int, limit: int = 50) -> CursorPage:
        dropped = max(0, self.oldest_id() - cursor - 1)
        matching = [e for e in self._events if e.id > cursor]
        page = matching[:limit]
        last = page[-1] if page else None
        return CursorPage(
            events=page,
            next_cursor=last.id if last else cursor,
            dropped=dropped,
            truncated=len(matching) > len(page),
        )

    @staticmethod
    def format_sse(event: StreamEvent) -> str:
        data = json.dumps(event.payload, separators=(",", ":"))
        return f"id: {event.id}\nevent: {event.type}\ndata: {data}\n\n"

    formatSse = format_sse


class StreamServer:
    def __init__(self, capacity: int = 1000) -> None:
        self.buffer = EventRingBuffer(capacity)

    def publish(
        self,
        event_type: StreamEventType,
        payload: dict[str, Any],
        now_ms: int = 0,
    ) -> StreamEvent:
        return self.buffer.publish(event_type, payload, now_ms)

    def stream_text(self, chunks: list[str], now_ms: int = 0) -> None:
        for chunk in chunks:
            self.publish("text-delta", {"delta": chunk}, now_ms)
        self.publish("finish", {"reason": "stop"}, now_ms)

    streamText = stream_text

    def get_events(self, cursor: int, limit: int = 50) -> CursorPage:
        return self.buffer.request(cursor, limit)

    getEvents = get_events

    def frames(self, cursor: int, limit: int = 50) -> list[str]:
        return [EventRingBuffer.format_sse(e) for e in self.get_events(cursor, limit).events]


@dataclass
class ParsedFrame:
    id: int
    type: StreamEventType
    payload: dict[str, Any]


def parse_sse(frame: str) -> ParsedFrame:
    lines = frame.split("\n")

    def header(key: str) -> str | None:
        prefix = f"{key}: "
        return next((line[len(prefix):] for line in lines if line.startswith(prefix)), None)

    id_text = header("id")
    event_type = header("event")
    data = header("data")
    if id_text is None or event_type is None or data is None:
        raise ValueError("malformed SSE frame")
    try:
        event_id = int(id_text)
    except ValueError as exc:
        raise ValueError("malformed SSE frame") from exc
    payload: Any = json.loads(data)
    if not isinstance(payload, dict):
        raise TypeError("malformed SSE data")
    return ParsedFrame(id=event_id, type=event_type, payload=payload)  # type: ignore[arg-type]


parseSse = parse_sse


class StreamClient:
    def __init__(self, server: StreamServer) -> None:
        self.server = server
        self.last_cursor = 0
        self.gap_detected = False
        self._buffered: dict[int, ParsedFrame] = {}

    @property
    def gapDetected(self) -> bool:
        return self.gap_detected

    def pull(self, limit: int = 50) -> list[ParsedFrame]:
        page = self.server.get_events(self.last_cursor, limit)
        if page.dropped > 0:
            self.gap_detected = True
        fresh: list[ParsedFrame] = []
        frames = [EventRingBuffer.format_sse(e) for e in page.events]
        highest = max(self._buffered, default=0)
        for frame in frames:
            parsed = parse_sse(frame)
            if parsed.id <= self.last_cursor or parsed.id in self._buffered:
                continue
            if self._buffered and parsed.id > highest + 1:
                self.gap_detected = True
            self._buffered[parsed.id] = parsed
            highest = max(highest, parsed.id)
            self.last_cursor = max(self.last_cursor, parsed.id)
            fresh.append(parsed)
        return fresh

    def message_text(self) -> str:
        ordered = sorted(self._buffered.values(), key=lambda f: f.id)
        return "".join(
            str(frame.payload.get("delta") or frame.payload.get("text") or "")
            for frame in ordered
            if frame.type == "text-delta"
        )

    messageText = message_text

    def frame_count(self) -> int:
        return len(self._buffered)

    frameCount = frame_count
