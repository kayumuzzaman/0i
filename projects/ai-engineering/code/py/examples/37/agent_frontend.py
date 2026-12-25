"""Chapter 37 Example: Agent Front Ends, Streaming Protocols & Channel Adapters.

Demonstrates:
1. SSE streaming protocol for agent turns (deltas, tool calls, approval gates).
2. Inbound Slack message translation (Teams is Exercise 37.3).
3. Resumable event buffer with cursor tracking.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Literal

EventType = Literal[
    "text-delta", "tool-call", "approval-required", "tool-result", "finish"
]


@dataclass
class AgentStreamEvent:
    id: int
    type: EventType
    payload: dict[str, Any]


class AgentStreamBuffer:
    def __init__(self) -> None:
        self._events: list[AgentStreamEvent] = []
        self._next_id = 1

    def emit(self, event_type: EventType, payload: dict[str, Any]) -> AgentStreamEvent:
        event = AgentStreamEvent(
            id=self._next_id,
            type=event_type,
            payload=payload,
        )
        self._next_id += 1
        self._events.append(event)
        return event

    def get_events_since(self, cursor: int) -> list[AgentStreamEvent]:
        return [e for e in self._events if e.id > cursor]


def format_sse(event: AgentStreamEvent) -> str:
    data = json.dumps(event.payload, separators=(",", ":"))
    return f"id: {event.id}\nevent: {event.type}\ndata: {data}\n\n"


@dataclass
class SlackWebhookPayload:
    channel_id: str
    user_id: str
    text: str


def adapt_slack_message(payload: SlackWebhookPayload) -> dict[str, str]:
    return {
        "channel": payload.channel_id,
        "user": payload.user_id,
        "text": payload.text.strip(),
    }


def run_demo() -> None:
    print("=== Chapter 37: Agent Front Ends and Streaming Channels ===")

    buffer = AgentStreamBuffer()

    # 1. Text delta
    e1 = buffer.emit("text-delta", {"text": "I will inspect the production database."})
    print(f"[SSE Event {e1.id}] type={e1.type} content='{e1.payload['text']}'")

    # 2. Tool call
    e2 = buffer.emit("tool-call", {
        "name": "query_db",
        "args": {"table": "users", "limit": 5},
    })
    args_json = json.dumps(e2.payload["args"], separators=(",", ":"))
    print(f"[SSE Event {e2.id}] type={e2.type} name='{e2.payload['name']}' args={args_json}")

    # 3. Approval required
    e3 = buffer.emit("approval-required", {
        "tool": "delete_records",
        "call_id": "call_99",
    })
    print(f"[SSE Event {e3.id}] type={e3.type} tool='{e3.payload['tool']}' call_id='{e3.payload['call_id']}'")

    # Simulated approval
    print("[Approval Gate] User approved call_99: confirmed")

    # 4. Tool result
    e4 = buffer.emit("tool-result", {
        "call_id": "call_99",
        "output": "Successfully updated 5 records.",
    })
    print(f"[SSE Event {e4.id}] type={e4.type} call_id='{e4.payload['call_id']}' output='{e4.payload['output']}'")

    # 5. Slack channel adapter
    slack_payload = SlackWebhookPayload(
        channel_id="C0123",
        user_id="U456",
        text="Run diagnostic",
    )
    adapted = adapt_slack_message(slack_payload)
    print(f"[Channel Adapter] Inbound Slack message converted: channel={adapted['channel']} user={adapted['user']} text='{adapted['text']}'")

    # 6. Resumable stream buffer replay
    missed_events = buffer.get_events_since(2)
    print(f"[Stream Resumption] Client reconnected with cursor=2; replayed {len(missed_events)} events")

    print("=== End Front End Demo ===")


if __name__ == "__main__":
    run_demo()
