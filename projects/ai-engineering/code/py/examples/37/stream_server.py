"""Chapter 37: a resumable agent stream with an approval gate, over real SSE.

    python examples/37/stream_server.py

The server and the client run in one process on 127.0.0.1 and a free port; the
HTTP and the Server-Sent Events are real. The agent's turn is scripted (a
refund that needs a person's approval), so the run is the same every time; the
parts use the AI SDK UI message stream's shapes, and each event also carries an
SSE id so that a dropped client can resume with Last-Event-ID.
"""

from __future__ import annotations

import http.client
import json
import re
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

Part = dict[str, Any]


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region server
class Turn:
    def __init__(self) -> None:
        self.events: list[Part] = []  # the buffer: event n has SSE id n + 1
        self.changed = threading.Condition()
        self.waiting: str | None = None  # approvalId the turn is paused on
        self.done = False

    def push(self, part: Part) -> None:
        with self.changed:
            self.events.append(part)
            self.done = self.done or part["type"] == "finish"
            self.changed.notify_all()  # wake every open stream


TURNS: dict[str, Turn] = {}


def start_turn(turn_id: str) -> None:
    """The scripted agent: read the invoice, then stop and ask before refunding."""
    turn = TURNS[turn_id] = Turn()
    turn.push({"type": "start", "messageId": f"msg_{turn_id}"})
    turn.push({"type": "text-start", "id": "t1"})
    for word in ["I'll ", "check ", "the ", "invoice ", "first."]:
        turn.push({"type": "text-delta", "id": "t1", "delta": word})
    turn.push({"type": "tool-input-available", "toolCallId": "call_1", "toolName": "lookup_invoice",
               "input": {"invoice": "KS-2026-0412"}})
    turn.push({"type": "tool-output-available", "toolCallId": "call_1", "output": {"total": "1,284.48", "status": "paid"}})
    turn.push({"type": "tool-input-available", "toolCallId": "call_2", "toolName": "issue_refund",
               "input": {"invoice": "KS-2026-0412", "amount": "1,284.48"}})
    turn.push({"type": "tool-approval-request", "toolCallId": "call_2", "approvalId": "appr_1",
               "reason": "Refunds move money"})
    turn.waiting = "appr_1"  # nothing more happens until a person answers


def take_approval(turn: Turn, approval_id: str) -> bool:
    """True for one request only. The server has a thread per request, so the check and the
    clearing are one step under the lock; as two steps, two quick clicks would refund twice."""
    with turn.changed:
        if turn.waiting != approval_id:
            return False
        turn.waiting = None
        return True


def resume(turn: Turn, approved: bool, note: str) -> None:
    turn.push({"type": "tool-approval-response", "approvalId": "appr_1", "approved": approved, "reason": note})
    if approved:
        turn.push({"type": "tool-output-available", "toolCallId": "call_2", "output": {"refund": "rf_77", "amount": "1,284.48"}})
        for word in [" Refund ", "rf_77 ", "is ", "issued."]:
            turn.push({"type": "text-delta", "id": "t1", "delta": word})
    else:
        turn.push({"type": "text-delta", "id": "t1", "delta": " I have not issued the refund."})
    turn.push({"type": "text-end", "id": "t1"})
    turn.push({"type": "finish", "finishReason": "stop"})


def resume_after(header: str | None, newest: int) -> int:
    """The last event the client saw. A value that is not an id of this turn means: from the start."""
    seen = int(header) if header and re.fullmatch(r"[0-9]{1,9}", header) else 0
    return seen if seen <= newest else 0


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # keep the transcript clean
        pass

    def _reply(self, status: int, body: str = "") -> None:
        data = body.encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers.get("content-length") or 0)).decode()
        approve = re.match(r"^/turns/([\w-]+)/approvals/([\w-]+)$", self.path)
        if self.path == "/turns":
            turn_id = f"turn_{len(TURNS) + 1}"
            start_turn(turn_id)
            self._reply(202, dumps({"turnId": turn_id}))
        elif approve and approve.group(1) in TURNS:
            turn, answer = TURNS[approve.group(1)], json.loads(body)
            if take_approval(turn, approve.group(2)):
                self._reply(204)
                resume(turn, answer["approved"], answer["note"])
            else:
                self._reply(404, '{"error":"not_found"}')
        else:
            self._reply(404, '{"error":"not_found"}')

    def do_GET(self) -> None:
        stream = re.match(r"^/turns/([\w-]+)/events$", self.path)
        if not stream or stream.group(1) not in TURNS:
            self._reply(404, '{"error":"not_found"}')
            return
        turn = TURNS[stream.group(1)]
        sent = resume_after(self.headers.get("last-event-id"), len(turn.events))
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("cache-control", "no-cache")
        self.send_header("x-accel-buffering", "no")  # ask proxies not to buffer the stream
        self.send_header("x-vercel-ai-ui-message-stream", "v1")
        self.send_header("connection", "close")
        self.end_headers()
        try:
            self.wfile.write(b": resumed\n\n")  # a comment line: clients ignore it, proxies see traffic
            while True:
                with turn.changed:
                    turn.changed.wait_for(lambda sent=sent: len(turn.events) > sent or turn.done)
                    batch, finished = turn.events[sent:], turn.done
                for part in batch:
                    sent += 1
                    self.wfile.write(f"id: {sent}\ndata: {dumps(part)}\n\n".encode())
                self.wfile.flush()
                if finished and sent == len(turn.events):
                    self.wfile.write(b"data: [DONE]\n\n")
                    return
        except (BrokenPipeError, ConnectionResetError):
            return  # the client went away; it will come back with Last-Event-ID
# endregion server


# region client
def read_stream(port: int, path: str, last_id: int, on_event: Callable[[int, str], bool]) -> int:
    """Read an SSE stream; call on_event for each event; stop early if it returns False."""
    conn = http.client.HTTPConnection("127.0.0.1", port)
    conn.request("GET", path, headers={"last-event-id": str(last_id)} if last_id else {})
    res = conn.getresponse()
    event_id, data = last_id, list[str]()
    try:
        while True:
            raw = res.readline()
            if not raw:
                return event_id
            line = raw.decode().rstrip("\n")
            if line.startswith(":"):
                continue  # comment
            if line.startswith("id: "):
                event_id = int(line[4:])
            elif line.startswith("data: "):
                data.append(line[6:])
            elif line == "" and data:
                keep_going = on_event(event_id, "\n".join(data))
                data = []
                if not keep_going:
                    return event_id  # the "network" drops here
    finally:
        conn.close()
# endregion client


# region session
def describe(part: Part) -> str:
    kind = part["type"]
    if kind == "text-delta":
        return f"text-delta {dumps(part['delta'])}"
    if kind == "tool-approval-response":
        return f"{kind} {part['approvalId']} approved={'true' if part['approved'] else 'false'}"
    if kind.startswith("tool-"):
        who = part.get("toolName", part.get("toolCallId"))
        return f"{kind} {who}" + (f" {part['approvalId']}" if "approvalId" in part else "")
    return kind


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()

    conn = http.client.HTTPConnection("127.0.0.1", port)
    conn.request("POST", "/turns", body='{"prompt":"Refund KS-2026-0412"}')
    turn_id = json.loads(conn.getresponse().read())["turnId"]
    conn.close()
    events_path = f"/turns/{turn_id}/events"
    seen: dict[int, Part] = {}

    def take(event_id: int, data: str) -> bool:
        if data == "[DONE]":
            return False
        if event_id in seen:
            return True  # a replayed event we already have
        seen[event_id] = json.loads(data)
        print(f"  id {str(event_id).rjust(2)} {describe(seen[event_id])}")
        return True

    print("== 1. connect, read five events, then lose the connection")
    last = read_stream(port, events_path, 0, lambda i, d: take(i, d) and i < 5)
    print(f"  dropped after id {last}")

    print("\n== 2. reconnect with Last-Event-ID; the turn is paused on an approval")
    found: list[Part] = []

    def until_approval(i: int, d: str) -> bool:
        more = take(i, d)
        if seen.get(i, {}).get("type") == "tool-approval-request":
            found.append(seen[i])
        return more and not found

    last = read_stream(port, events_path, last, until_approval)
    approval = found[0]
    print(f"  waiting for a person: {approval['approvalId']} ({approval['reason']})")

    print("\n== 3. the person approves; the client listens again from where it was")
    result: list[int] = []
    listener = threading.Thread(target=lambda: result.append(read_stream(port, events_path, last, take)))
    listener.start()
    conn = http.client.HTTPConnection("127.0.0.1", port)
    conn.request("POST", f"/turns/{turn_id}/approvals/{approval['approvalId']}",
                 body=dumps({"approved": True, "note": "Approved by finance; original card only"}))
    conn.getresponse().read()
    conn.close()
    listener.join(timeout=10)
    last = result[0]

    text = "".join(p["delta"] for p in seen.values() if p["type"] == "text-delta")
    print(f"\nreassembled reply: {dumps(text)}")
    no_gaps = "true" if all(k == i + 1 for i, k in enumerate(seen)) else "false"
    print(f"events received: {len(seen)}; ids 1 to {last}, no gaps: {no_gaps}")
    server.shutdown()
# endregion session


if __name__ == "__main__":
    main()
