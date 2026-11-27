"""Exercise 37.1 Solution: Server-Sent Events (SSE) Protocol Encoder and Parser."""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass
class SseMessage:
    data: str
    id: str | None = None
    event: str | None = None


class SseCodec:
    def encode(self, msg: SseMessage) -> str:
        out: list[str] = []
        if msg.id is not None:
            out.append(f"id: {msg.id}")
        if msg.event is not None:
            out.append(f"event: {msg.event}")
        for line in msg.data.split("\n"):
            out.append(f"data: {line}")
        return "\n".join(out) + "\n\n"

    def parse(self, raw: str) -> list[SseMessage]:
        messages: list[SseMessage] = []
        blocks = re.split(r"\r?\n\r?\n", raw)

        for block in blocks:
            if not block.strip():
                continue

            msg_id: str | None = None
            msg_event: str | None = None
            data_lines: list[str] = []

            for line in re.split(r"\r?\n", block):
                if line.startswith("id:"):
                    msg_id = line[3:].strip()
                elif line.startswith("event:"):
                    msg_event = line[6:].strip()
                elif line.startswith("data:"):
                    data_lines.append(line[5:].strip())

            if data_lines or msg_id is not None or msg_event is not None:
                messages.append(
                    SseMessage(
                        id=msg_id,
                        event=msg_event,
                        data="\n".join(data_lines),
                    )
                )

        return messages
