"""Exercise 37.1 Starter: Server-Sent Events (SSE) Protocol Encoder and Parser."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class SseMessage:
    data: str
    id: str | None = None
    event: str | None = None


class SseCodec:
    def encode(self, msg: SseMessage) -> str:
        # TODO: Encode id, event, and data lines terminated by double newline
        return ""

    def parse(self, raw: str) -> list[SseMessage]:
        # TODO: Split stream into event blocks and parse id, event, and multi-line data
        return []
