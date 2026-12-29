"""Chapter 40 example: the checks of Lore's MCP endpoint, in the order v3 runs them, and
v4's idempotent ambient digest.

1. Tokens: 32 random bytes handed out once; only their SHA-256 is stored.
2. One POST to /mcp: token, JSON-RPC shape, _meta, the mirrored headers, the version,
   then the method; a tool's scope, an unknown tool and a failing tool.
3. A digest keyed by (tenant, groups, key): a retry returns the stored digest.

No HTTP server, no SDK and no model: each request is a plain dict handed to a function,
so the order of the checks is visible. The capstone's v3 and v4 do the same behind
FastAPI. Run: python examples/40/lore_mcp.py
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, cast

VERSION = "2026-07-28"
VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPS_KEY = "io.modelcontextprotocol/clientCapabilities"


def _json(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _obj(value: Any) -> dict[str, Any]:
    """The value if it is a JSON object, otherwise an empty one."""
    return cast("dict[str, Any]", value) if isinstance(value, dict) else {}


# region tokens
@dataclass(frozen=True)
class TokenRecord:
    client: str
    tenant_id: str
    scopes: list[str]
    expires_at: int


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


@dataclass
class TokenStore:
    """The store holds hashes. A copy of it gives an attacker no token that works."""

    by_hash: dict[str, TokenRecord] = field(default_factory=dict[str, TokenRecord])

    def issue(self, record: TokenRecord) -> str:
        raw = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        token = f"mcp_{raw}"
        self.by_hash[_sha256(token)] = record
        return token

    def verify(self, token: str, now: int) -> TokenRecord | None:
        record = self.by_hash.get(_sha256(token))
        return record if record and now < record.expires_at else None


# endregion tokens


# region endpoint
@dataclass
class Tool:
    scope: str
    run: Callable[[dict[str, Any], TokenRecord], Any]


def handle(
    headers: dict[str, str],
    body: dict[str, Any],
    tokens: TokenStore,
    tools: dict[str, Tool],
    now: int,
) -> dict[str, Any]:
    """One POST to /mcp. Each check that fails ends the request with its own answer."""
    rid = body.get("id")

    def fail(status: int, code: int, message: str) -> dict[str, Any]:
        error = {"code": code, "message": message}
        return {"status": status, "body": {"jsonrpc": "2.0", "id": rid, "error": error}}

    def ok(**result: Any) -> dict[str, Any]:
        full = {"resultType": "complete", **result}
        return {"status": 200, "body": {"jsonrpc": "2.0", "id": rid, "result": full}}

    # 1. Who is asking: an HTTP answer, not a JSON-RPC one.
    bearer = headers.get("Authorization", "").removeprefix("Bearer ")
    who = tokens.verify(bearer, now)
    if who is None:
        metadata = "https://lore.example/.well-known/oauth-protected-resource/mcp"
        challenge = f'Bearer resource_metadata="{metadata}", error="invalid_token"'
        return {"status": 401, "www_authenticate": challenge}
    # 2. A JSON-RPC request at all.
    method, params = body.get("method"), _obj(body.get("params"))
    if body.get("jsonrpc") != "2.0" or not isinstance(method, str) or rid is None:
        return fail(400, -32600, "Invalid Request")
    # 3. Every request says which version it speaks, in params._meta.
    meta = _obj(params.get("_meta"))
    version = meta.get(VERSION_KEY)
    if not isinstance(version, str) or not isinstance(meta.get(CAPS_KEY), dict):
        return fail(400, -32602, "Invalid params: missing required _meta fields")
    # 4. Headers a proxy may route on must say what the body says.
    name = params.get("name")
    if headers.get("MCP-Protocol-Version") != version:
        return fail(400, -32020, "Header mismatch: MCP-Protocol-Version")
    if headers.get("Mcp-Method") != method:
        return fail(400, -32020, "Header mismatch: Mcp-Method")
    if method == "tools/call" and headers.get("Mcp-Name") != name:
        return fail(400, -32020, "Header mismatch: Mcp-Name")
    # 5. A version this server speaks.
    if version != VERSION:
        return fail(400, -32022, f"Unsupported protocol version: {version}")
    # 6. The method.
    if method == "server/discover":
        return ok(supportedVersions=[VERSION])
    if method == "tools/list":
        return ok(tools=list(tools))
    if method == "tools/call":
        tool = tools.get(str(name))
        if tool is None:
            return fail(200, -32602, f"Unknown tool: {name}")
        if tool.scope not in who.scopes:
            challenge = (
                f'Bearer error="insufficient_scope", scope="{tool.scope}", '
                'resource_metadata="https://lore.example/.well-known/oauth-protected-resource/mcp"'
            )
            return {"status": 403, "www_authenticate": challenge}
        try:
            text = _json(tool.run(_obj(params.get("arguments")), who))
            return ok(content=[{"type": "text", "text": text}], isError=False)
        except Exception as error:  # noqa: BLE001 - a failing tool is a tool result
            return ok(content=[{"type": "text", "text": str(error)}], isError=True)
    return fail(404, -32601, f"Method not found: {method}")


# endregion endpoint


# region digest
@dataclass
class DigestStore:
    """Keyed by tenant, groups and key: two teams, or two readers, never share a digest."""

    stored: dict[str, dict[str, Any]] = field(default_factory=dict[str, dict[str, Any]])
    calls: int = 0

    def run(
        self, tenant_id: str, groups: list[str], key: str, events: list[dict[str, str]]
    ) -> dict[str, Any]:
        lookup = _json([tenant_id, sorted(set(groups)), key])
        found = self.stored.get(lookup)
        if found:
            return {**found, "replay": True}
        visible = [e for e in events if not e.get("group") or e["group"] in groups]
        self.calls += 1  # the one place a summariser model would be called
        digest = {
            "summary": "; ".join(f"[{e['source']}] {e['summary']}" for e in visible),
            "sources": len(visible),
        }
        self.stored[lookup] = digest
        return {**digest, "replay": False}


# endregion digest


def main() -> None:
    now = 1_000_000
    tokens = TokenStore()
    reader = tokens.issue(TokenRecord("ide", "sre", ["tools:read"], now + 3600))
    expired = tokens.issue(TokenRecord("old", "sre", ["tools:read"], now - 1))

    def failing(_args: dict[str, Any], _who: TokenRecord) -> Any:
        raise TimeoutError("metrics backend timed out")

    tools = {
        "search_docs": Tool("tools:read", lambda a, who: {"tenant": who.tenant_id, "query": a.get("query"), "hits": ["sre-01"]}),
        "draft_ticket": Tool("tools:execute", lambda _a, _who: {"status": "paused_for_approval"}),
        "get_metrics": Tool("tools:read", failing),
    }  # fmt: skip

    print("1. Tokens")
    print(
        f"   a token is {len(reader)} characters; "
        f"the store keeps {len(tokens.by_hash)} hashes of 64 hex characters"
    )
    holds = "true" if reader in tokens.by_hash else "false"
    print(f"   the store holds the token itself: {holds}")

    def rpc(method: str, params: dict[str, Any] | None = None, version: str = VERSION) -> dict[str, Any]:  # fmt: skip
        meta: dict[str, Any] = {VERSION_KEY: version, CAPS_KEY: {}}
        return {"jsonrpc": "2.0", "id": 1, "method": method, "params": {**(params or {}), "_meta": meta}}  # fmt: skip

    def headers_for(token: str, body: dict[str, Any]) -> dict[str, str]:
        h = {
            "Authorization": f"Bearer {token}",
            "MCP-Protocol-Version": body["params"]["_meta"][VERSION_KEY],
            "Mcp-Method": body["method"],
        }
        if isinstance(body["params"].get("name"), str):
            h["Mcp-Name"] = body["params"]["name"]
        return h

    def show(label: str, headers: dict[str, str], body: dict[str, Any]) -> None:
        reply = handle(headers, body, tokens, tools, now)
        rbody = _obj(reply.get("body"))
        error, result = rbody.get("error"), _obj(rbody.get("result"))
        if reply.get("www_authenticate"):
            detail = reply["www_authenticate"].split(",")[0]
        elif error:
            detail = f"error {error['code']}"
        elif isinstance(result.get("tools"), list):
            detail = "tools " + ", ".join(result["tools"])
        elif "isError" in result:
            detail = f"isError {'true' if result['isError'] else 'false'}"
        else:
            detail = f"result {_json(result)}"
        print(f"   {label:<38} {reply['status']}  {detail}")

    print("\n2. POST /mcp, one request per line")
    call = rpc("tools/call", {"name": "search_docs", "arguments": {"query": "pager"}})
    show("no token", {}, call)
    show("expired token", headers_for(expired, call), call)
    show("not JSON-RPC", headers_for(reader, call), {"method": "tools/call"})
    show(
        "no _meta",
        headers_for(reader, call),
        {**call, "params": {"name": "search_docs"}},
    )
    wrong = {**headers_for(reader, call), "Mcp-Name": "draft_ticket"}
    show("Mcp-Name says draft_ticket", wrong, call)
    old = rpc("tools/list", {}, "2025-11-25")
    show("version 2025-11-25", headers_for(reader, old), old)
    listing = rpc("tools/list")
    show("tools/list", headers_for(reader, listing), listing)
    show("tools/call search_docs", headers_for(reader, call), call)
    write = rpc("tools/call", {"name": "draft_ticket", "arguments": {}})
    show("tools/call draft_ticket (read token)", headers_for(reader, write), write)
    unknown = rpc("tools/call", {"name": "drop_tables", "arguments": {}})
    show("tools/call drop_tables", headers_for(reader, unknown), unknown)
    fails = rpc("tools/call", {"name": "get_metrics", "arguments": {}})
    show("tools/call get_metrics (fails)", headers_for(reader, fails), fails)
    nope = rpc("resources/list")
    show("resources/list", headers_for(reader, nope), nope)

    print("\n3. Ambient digest")
    digests = DigestStore()
    events = [
        {"source": "pager", "summary": "auth-service p99 1450 ms"},
        {"source": "deploy", "summary": "canary 12 promoted"},
        {
            "source": "incident",
            "summary": "root credential rotated",
            "group": "incidents",
        },
    ]

    def report(who: str, d: dict[str, Any]) -> None:
        replay = "true" if d["replay"] else "false"
        print(f"   {who:<22} sources {d['sources']}, replay {replay}: {d['summary']}")

    report("sre, key mon-09", digests.run("sre", ["sre"], "mon-09", events))
    report("sre, key mon-09 again", digests.run("sre", ["sre"], "mon-09", events))
    report(
        "sre+incidents, mon-09",
        digests.run("sre", ["incidents", "sre"], "mon-09", events),
    )
    report(
        "payments, mon-09", digests.run("payments", ["payments"], "mon-09", events[:1])
    )
    print(f"   summariser calls: {digests.calls} for 4 requests")


if __name__ == "__main__":
    main()
