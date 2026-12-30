"""Chapter 24: the Kestrel incident MCP server, protocol revision 2026-07-28.

No SDK: every message is built by hand so you can see the wire. The message
handler `handle` knows nothing about transports. Run this file directly and it
speaks stdio: one JSON-RPC message per line on stdin, one reply per line on
stdout, logs on stderr, exit when stdin closes.

    python examples/24/kestrel_server.py      # waits for messages on stdin

http_auth.py binds the same handler to Streamable HTTP.
The incidents are rows of code/shared/kestrel/incidents.csv (synthetic).
"""

from __future__ import annotations

import json
import sys
from typing import Any, cast

PROTOCOL_VERSION = "2026-07-28"
SUPPORTED_VERSIONS = [PROTOCOL_VERSION]
VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"
SERVER_INFO = {"name": "kestrel-incidents", "version": "1.0.0"}

Json = dict[str, Any]


def _obj(value: Any) -> Json:
    """The value if it is a JSON object, else an empty one."""
    return cast(Json, value) if isinstance(value, dict) else {}


def dumps(value: Any) -> str:
    """Compact JSON, byte for byte what JSON.stringify writes in the TypeScript track."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region data
INCIDENTS: list[dict[str, Any]] = [
    {
        "id": "KES-INCIDENT-001",
        "severity": "SEV3",
        "title": "Find the webhook owner",
        "minutes": 31,
        "mitigation": "Identify Relay as the delivery owner.",
    },
    {
        "id": "KES-INCIDENT-004",
        "severity": "SEV2",
        "title": "Deleted subject remains in vector search",
        "minutes": 70,
        "mitigation": "Tombstone every derived copy and verify each store acknowledgment.",
    },
    {
        "id": "KES-INCIDENT-008",
        "severity": "SEV2",
        "title": "Payment timeout enables a second submit",
        "minutes": 32,
        "mitigation": "Recover the session and block submit until reconciliation.",
    },
]

HANDOFF_RUNBOOK = (
    "At handoff, record impact, owners, the last safe configuration and the "
    "time of the next update. The on-call engineer stays commander until "
    "another engineer explicitly accepts the role."
)
# endregion data

# region tools
TOOLS: list[Json] = [
    {
        "name": "list_incidents",
        "title": "List incidents",
        "description": "List Kestrel incidents, optionally filtered by severity. Read-only.",
        "inputSchema": {
            "type": "object",
            "properties": {"severity": {"type": "string", "enum": ["SEV1", "SEV2", "SEV3"]}},
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "get_incident",
        "title": "Get one incident",
        "description": "Fetch one incident by id, such as KES-INCIDENT-004. Read-only.",
        "inputSchema": {
            "type": "object",
            "properties": {"id": {"type": "string", "pattern": "^KES-INCIDENT-[0-9]{3}$"}},
            "required": ["id"],
            "additionalProperties": False,
        },
        "outputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "severity": {"type": "string"},
                "title": {"type": "string"},
                "minutes": {"type": "integer"},
                "mitigation": {"type": "string"},
            },
            "required": ["id", "severity", "title", "minutes", "mitigation"],
        },
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "escalate_incident",
        "title": "Escalate an incident",
        "description": "Page the owning team for an incident. Changes state: a human should confirm.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id": {"type": "string", "pattern": "^KES-INCIDENT-[0-9]{3}$"},
                "reason": {"type": "string", "minLength": 10},
            },
            "required": ["id", "reason"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True},
    },
]

# The OAuth scope each tool needs over HTTP. stdio uses no OAuth at all.
REQUIRED_SCOPE = {
    "list_incidents": "incidents:read",
    "get_incident": "incidents:read",
    "escalate_incident": "incidents:write",
}

_escalated: set[str] = set()


def _text_result(text: str, is_error: bool = False, structured: Any = None) -> Json:
    result: Json = {"resultType": "complete", "content": [{"type": "text", "text": text}]}
    if structured is not None:
        result["structuredContent"] = structured
    result["isError"] = is_error
    return result


def _call_tool(name: str, args: Json) -> Json:
    if name == "list_incidents":
        if "severity" in args and args["severity"] not in ("SEV1", "SEV2", "SEV3"):
            return _text_result(f"severity must be SEV1, SEV2 or SEV3, not {dumps(args['severity'])}.", True)
        rows = [
            {"id": i["id"], "severity": i["severity"], "title": i["title"]}
            for i in INCIDENTS
            if "severity" not in args or i["severity"] == args["severity"]
        ]
        return _text_result(dumps(rows), False, rows)
    incident_id = args["id"] if isinstance(args.get("id"), str) else ""
    incident = next((i for i in INCIDENTS if i["id"] == incident_id), None)
    if incident is None:
        # A tool execution error: the request was well formed, the work failed.
        # The text tells the model how to recover.
        known = ", ".join(i["id"] for i in INCIDENTS)
        return _text_result(f"No incident {dumps(incident_id)}. Known ids: {known}.", True)
    if name == "get_incident":
        return _text_result(dumps(incident), False, incident)
    reason = args["reason"].strip() if isinstance(args.get("reason"), str) else ""
    if len(reason) < 10:
        return _text_result("reason must say why, in at least 10 characters.", True)
    already = incident_id in _escalated
    _escalated.add(incident_id)
    state = "already escalated" if already else "escalated"
    paged = "was not paged again" if already else "has been paged"
    return _text_result(f"{incident_id} {state}; the owning team {paged}.", False,
                        {"id": incident_id, "state": state})
# endregion tools


CACHE = {"ttlMs": 300_000, "cacheScope": "public"}


def _error(msg_id: Any, code: int, message: str, data: Any = None) -> Json:
    err: Json = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": msg_id, "error": err}


# region handle
def handle(msg: Any) -> Json | None:
    """Handle one parsed JSON-RPC message.

    Returns the response, or None for a notification (a message with no id),
    which must never be answered.
    """
    req = _obj(msg)
    if req.get("jsonrpc") != "2.0" or not isinstance(req.get("method"), str):
        return _error(req.get("id"), -32600, "Invalid Request")
    if "id" not in req:
        return None  # e.g. notifications/cancelled
    msg_id = req["id"]
    if isinstance(msg_id, bool) or not isinstance(msg_id, (str, int)):
        return _error(None, -32600, "Invalid Request: id must be a string or an integer")
    if req["method"] == "initialize":
        # A legacy client cannot fall forward, so name the versions we do speak.
        return _error(msg_id, -32601, "initialize is not supported: send server/discover",
                      {"supported": SUPPORTED_VERSIONS})
    params = _obj(req.get("params"))
    meta = _obj(params.get("_meta"))
    version = meta.get(VERSION_KEY)
    # Stateless: every request carries its own version and capabilities.
    if not isinstance(version, str) or not isinstance(meta.get(CAPABILITIES_KEY), dict):
        return _error(msg_id, -32602, "Invalid params: missing required _meta fields")
    if version not in SUPPORTED_VERSIONS:
        return _error(msg_id, -32022, "Unsupported protocol version",
                      {"supported": SUPPORTED_VERSIONS, "requested": version})

    def ok(result: Json) -> Json:
        return {"jsonrpc": "2.0", "id": msg_id,
                "result": {**result, "_meta": {"io.modelcontextprotocol/serverInfo": SERVER_INFO}}}

    method = req["method"]
    if method == "server/discover":
        return ok({
            "resultType": "complete",
            "supportedVersions": SUPPORTED_VERSIONS,
            "capabilities": {"tools": {}, "resources": {}, "prompts": {}},
            "instructions": "Kestrel incidents. Read with list_incidents and get_incident.",
            **CACHE,
        })
    if method == "tools/list":
        return ok({"resultType": "complete", "tools": TOOLS, **CACHE})
    if method == "tools/call":
        name = params.get("name")
        if not isinstance(name, str) or not any(t["name"] == name for t in TOOLS):
            shown = "undefined" if name is None else str(name)
            return _error(msg_id, -32602, f"Unknown tool: {shown}")
        args = _obj(params.get("arguments"))
        return ok(_call_tool(name, args))
    if method == "resources/list":
        return ok({
            "resultType": "complete",
            "resources": [{
                "uri": "kestrel://runbooks/handoff",
                "name": "handoff",
                "title": "On-call handoff runbook",
                "mimeType": "text/plain",
            }],
            **CACHE,
        })
    if method == "resources/templates/list":
        return ok({
            "resultType": "complete",
            "resourceTemplates": [{
                "uriTemplate": "kestrel://incidents/{id}",
                "name": "incident",
                "title": "One incident as JSON",
                "mimeType": "application/json",
            }],
            **CACHE,
        })
    if method == "resources/read":
        uri = params["uri"] if isinstance(params.get("uri"), str) else ""
        if uri == "kestrel://runbooks/handoff":
            return ok({"resultType": "complete",
                       "contents": [{"uri": uri, "mimeType": "text/plain", "text": HANDOFF_RUNBOOK}],
                       **CACHE})
        incident = next((i for i in INCIDENTS if f"kestrel://incidents/{i['id']}" == uri), None)
        if incident is not None:
            return ok({"resultType": "complete",
                       "contents": [{"uri": uri, "mimeType": "application/json", "text": dumps(incident)}],
                       "ttlMs": 60_000, "cacheScope": "private"})
        return _error(msg_id, -32602, "Resource not found", {"uri": uri})
    if method == "prompts/list":
        return ok({
            "resultType": "complete",
            "prompts": [{
                "name": "handoff_note",
                "title": "Write a handoff note",
                "description": "Draft an on-call handoff note for one incident.",
                "arguments": [{"name": "incident_id", "description": "Incident id", "required": True}],
            }],
            **CACHE,
        })
    if method == "prompts/get":
        args = _obj(params.get("arguments"))
        if params.get("name") != "handoff_note":
            shown = "undefined" if params.get("name") is None else str(params.get("name"))
            return _error(msg_id, -32602, f"Unknown prompt: {shown}")
        incident = next((i for i in INCIDENTS if i["id"] == args.get("incident_id")), None)
        if incident is None:
            return _error(msg_id, -32602, "Missing or unknown argument: incident_id")
        text = (f"Write an on-call handoff note for {incident['id']} ({incident['severity']}, "
                f"\"{incident['title']}\"). Follow the runbook: {HANDOFF_RUNBOOK}")
        return ok({
            "resultType": "complete",
            "description": f"Handoff note for {incident['id']}",
            "messages": [{"role": "user", "content": {"type": "text", "text": text}}],
        })
    return _error(msg_id, -32601, f"Method not found: {method}")
# endregion handle


# region stdio
def handle_line(line: str) -> Json | None:
    """Parse one line. A line that is not JSON gets -32700 (Parse error)."""
    try:
        msg = json.loads(line)
    except json.JSONDecodeError:
        return _error(None, -32700, "Parse error")
    return handle(msg)


def serve_stdio() -> None:
    print("kestrel-incidents: ready on stdio", file=sys.stderr, flush=True)
    for line in sys.stdin:  # ends when the client closes stdin
        if not line.strip():
            continue
        reply = handle_line(line)
        if reply is not None:
            # stdout carries MCP messages only; dumps never emits a newline.
            sys.stdout.write(dumps(reply) + "\n")
            sys.stdout.flush()
# endregion stdio


if __name__ == "__main__":
    serve_stdio()
