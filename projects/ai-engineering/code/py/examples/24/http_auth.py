"""Chapter 24: the Kestrel server over Streamable HTTP, protected the way the
2026-07-28 authorization spec describes.

    python examples/24/http_auth.py

One process plays three parts on 127.0.0.1 and a free port:
  - an authorization server (issuer <server>/auth) with a form-encoded token
    endpoint that grants client_credentials tokens bound to a resource;
  - the MCP server at <server>/mcp, a resource server that publishes
    /.well-known/oauth-protected-resource/mcp and answers 401 with
    resource_metadata, and 403 insufficient_scope;
  - a client that discovers all of that from a single 401.
The traffic is real HTTP over loopback; nothing leaves the machine.
A browser sign-in (authorization code + PKCE) is the same discovery with a
different grant; see Behind the Login for that flow.
"""

from __future__ import annotations

import base64
import json
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, cast

from kestrel_server import PROTOCOL_VERSION, REQUIRED_SCOPE, dumps, handle

Json = dict[str, Any]

# region authorization-server
CLIENTS = {"kestrel-agent": {"secret": "book-only-secret", "scopes": ["incidents:read"]}}
KNOWN_RESOURCES: set[str] = set()  # filled in once the port is known
TOKENS: dict[str, Json] = {}


def token_endpoint(headers: Any, body: str) -> tuple[int, Json]:
    # RFC 6749 section 4.4 and OAuth 2.1: the body is form-encoded, not JSON.
    if not (headers.get("content-type") or "").startswith("application/x-www-form-urlencoded"):
        return 400, {"error": "invalid_request", "error_description": "body must be application/x-www-form-urlencoded"}
    form = dict(urllib.parse.parse_qsl(body))
    # Client authentication: HTTP Basic (client_secret_basic).
    basic = re.match(r"^Basic (.+)$", headers.get("authorization") or "")
    try:
        client_id, _, secret = base64.b64decode(basic.group(1) if basic else "").decode().partition(":")
    except ValueError:  # not base64, or not text
        client_id, secret = "", ""
    client = CLIENTS.get(client_id)
    if client is None or client["secret"] != secret:
        return 401, {"error": "invalid_client"}
    if form.get("grant_type") != "client_credentials":
        return 400, {"error": "unsupported_grant_type"}
    resource = form.get("resource", "")
    if resource not in KNOWN_RESOURCES:
        return 400, {"error": "invalid_target"}  # RFC 8707
    asked = [s for s in form.get("scope", "").split(" ") if s]
    # No scope is refused as well: a token that may do nothing should not exist.
    if not asked or any(s not in client["scopes"] for s in asked):
        return 400, {"error": "invalid_scope"}
    token = secrets.token_hex(16)
    TOKENS[token] = {"aud": resource, "scope": asked, "exp": time.time() + 600}
    return 200, {"access_token": token, "token_type": "Bearer", "expires_in": 600, "scope": " ".join(asked)}
# endregion authorization-server


# region resource-server
def mcp_endpoint(method: str, headers: Any, body: str, base: str) -> tuple[int, Json | None, Json]:
    resource = f"{base}/mcp"
    metadata_url = f"{base}/.well-known/oauth-protected-resource/mcp"
    origin = headers.get("origin")
    if origin is not None and origin != base:
        return 403, None, {"error": {"code": -32600, "message": "Origin not allowed"}, "jsonrpc": "2.0"}
    if method != "POST":
        return 405, {"allow": "POST"}, {}

    bearer = re.match(r"^Bearer (.+)$", headers.get("authorization") or "")
    grant = TOKENS.get(bearer.group(1)) if bearer else None
    if grant is None or grant["exp"] < time.time() or grant["aud"] != resource:
        # 401 names where to learn how to get a token, and the scope to ask for.
        why = ', error="invalid_token"' if bearer else ""
        challenge = f'Bearer resource_metadata="{metadata_url}", scope="incidents:read"{why}'
        return 401, {"www-authenticate": challenge}, {}

    try:
        parsed = json.loads(body)
    except json.JSONDecodeError:
        return 400, None, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
    if not isinstance(parsed, dict):
        return 400, None, {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    msg = cast(Json, parsed)
    params: Json = msg.get("params") or {}
    meta: Json = params.get("_meta") or {}
    version = meta.get("io.modelcontextprotocol/protocolVersion")
    name = params.get("name", params.get("uri"))
    if headers.get("mcp-protocol-version") != version:
        mismatch = "MCP-Protocol-Version"
    elif headers.get("mcp-method") != msg.get("method"):
        mismatch = "Mcp-Method"
    elif name is not None and headers.get("mcp-name") != name:
        mismatch = "Mcp-Name"
    else:
        mismatch = None
    if mismatch:
        return 400, None, {"jsonrpc": "2.0", "id": msg.get("id"),
                           "error": {"code": -32020, "message": f"Header mismatch: {mismatch}"}}

    # Every method needs the scope that the 401 names; a tool can ask for another one.
    # An unknown tool needs none: `handle` says that it does not exist.
    needed = REQUIRED_SCOPE.get(params.get("name", "")) if msg.get("method") == "tools/call" else "incidents:read"
    if needed and needed not in grant["scope"]:
        challenge = f'Bearer error="insufficient_scope", scope="{needed}", resource_metadata="{metadata_url}"'
        return 403, {"www-authenticate": challenge}, {}

    reply = handle(msg)
    if reply is None:
        return 202, None, {}  # a notification gets no body
    error: Json = reply.get("error") or {}
    code = error.get("code")
    # Missing _meta keys is malformed (400); an unknown tool is not (200).
    missing_meta = "missing required _meta" in str(error.get("message"))
    bad_request = code in (-32600, -32022) or (code == -32602 and missing_meta)
    status = 404 if code == -32601 else 400 if bad_request else 200
    return status, None, reply
# endregion resource-server


def serve() -> tuple[str, Any]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # keep the transcript clean
            pass

        def _route(self) -> None:
            length = int(self.headers.get("content-length") or 0)
            body = self.rfile.read(length).decode() if length else ""
            path = urllib.parse.urlsplit(self.path).path
            status, headers, payload = 404, None, {"error": "not_found"}
            if path == "/.well-known/oauth-protected-resource/mcp" and self.command == "GET":
                # RFC 9728 protected resource metadata.
                status, payload = 200, {
                    "resource": f"{base}/mcp",
                    "authorization_servers": [f"{base}/auth"],
                    "scopes_supported": ["incidents:read", "incidents:write"],
                    "bearer_methods_supported": ["header"],
                }
            elif path == "/.well-known/oauth-authorization-server/auth" and self.command == "GET":
                # RFC 8414 metadata; the issuer has a path, so the path goes after the well-known part.
                status, payload = 200, {
                    "issuer": f"{base}/auth",
                    # RFC 8414 requires these two even when no grant uses them; real
                    # clients (the official SDK among them) refuse metadata without them.
                    "authorization_endpoint": f"{base}/auth/authorize",
                    "response_types_supported": [],
                    "token_endpoint": f"{base}/auth/token",
                    "grant_types_supported": ["client_credentials"],
                    "token_endpoint_auth_methods_supported": ["client_secret_basic"],
                    "scopes_supported": ["incidents:read", "incidents:write"],
                }
            elif path == "/auth/authorize":
                status, payload = 400, {"error": "unsupported_response_type"}  # client_credentials only
            elif path == "/auth/token" and self.command == "POST":
                status, payload = token_endpoint(self.headers, body)
            elif path == "/mcp":
                status, headers, payload = mcp_endpoint(self.command, self.headers, body, base)
            data = dumps(payload).encode() if payload else b""
            self.send_response(status)
            self.send_header("content-type", "application/json")
            for key, value in (headers or {}).items():
                self.send_header(key, value)
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        do_GET = do_POST = do_DELETE = _route

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    base = f"http://127.0.0.1:{server.server_address[1]}"
    KNOWN_RESOURCES.add(f"{base}/mcp")
    KNOWN_RESOURCES.add("https://billing.kestrel.example/mcp")  # another server's audience
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return base, server


# region client
META = {
    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
    "io.modelcontextprotocol/clientInfo": {"name": "kestrel-agent", "version": "1.0.0"},
    "io.modelcontextprotocol/clientCapabilities": {},
}
_next_id = [1]


def fetch(url: str, method: str = "GET", headers: Json | None = None, body: str | None = None) -> tuple[int, Any, str]:
    request = urllib.request.Request(url, method=method, headers=headers or {},
                                     data=body.encode() if body is not None else None)
    try:
        with urllib.request.urlopen(request) as res:
            return res.status, res.headers, res.read().decode()
    except urllib.error.HTTPError as err:  # 4xx and 5xx still carry headers and a body
        return err.code, err.headers, err.read().decode()


def post(url: str, method: str, params: Json, token: str | None = None, extra: Json | None = None) -> Json:
    body = {"jsonrpc": "2.0", "id": _next_id[0], "method": method, "params": {**params, "_meta": META}}
    _next_id[0] += 1
    headers = {
        "content-type": "application/json",
        "accept": "application/json, text/event-stream",
        "mcp-protocol-version": PROTOCOL_VERSION,
        "mcp-method": method,
    }
    name = params.get("name", params.get("uri"))
    if name:
        headers["mcp-name"] = name
    if token:
        headers["authorization"] = f"Bearer {token}"
    headers.update(extra or {})
    status, res_headers, text = fetch(url, "POST", headers, dumps(body))
    return {"status": status, "auth": res_headers.get("www-authenticate"), "json": json.loads(text) if text else None}


def get_token(as_meta: Json, scope: str, resource: str, credentials: str = "kestrel-agent:book-only-secret") -> Json:
    basic = base64.b64encode(credentials.encode()).decode()
    form = urllib.parse.urlencode({"grant_type": "client_credentials", "scope": scope, "resource": resource})
    status, _, text = fetch(as_meta["token_endpoint"], "POST", {
        "content-type": "application/x-www-form-urlencoded", "authorization": f"Basic {basic}"}, form)
    return {"status": status, "json": json.loads(text)}
# endregion client


# region session
def main() -> None:
    base, server = serve()
    mcp = f"{base}/mcp"

    def hide(value: Any) -> str:
        # The port changes every run; print <server> in its place.
        return (value if isinstance(value, str) else dumps(value)).replace(base, "<server>")

    print("== 1. call without a token")
    first = post(mcp, "tools/list", {})
    print(f"status {first['status']}; WWW-Authenticate: {hide(first['auth'])}")

    print("\n== 2. follow resource_metadata (RFC 9728)")
    prm_url = re.findall(r'resource_metadata="([^"]+)"', first["auth"] or "")[0]
    prm = json.loads(fetch(prm_url)[2])
    print(f"resource: {hide(prm['resource'])}; authorization_servers: {hide(prm['authorization_servers'])}")

    print("\n== 3. authorization server metadata (RFC 8414, path inserted)")
    issuer = urllib.parse.urlsplit(str(prm["authorization_servers"][0]))
    as_url = f"{issuer.scheme}://{issuer.netloc}/.well-known/oauth-authorization-server{issuer.path}"
    as_meta = json.loads(fetch(as_url)[2])
    print(f"fetched {hide(as_url)}")
    matches = "true" if as_meta["issuer"] == prm["authorization_servers"][0] else "false"
    print(f"issuer matches: {matches}; token_endpoint: {hide(as_meta['token_endpoint'])}")

    print("\n== 4. token request: form-encoded, with resource (RFC 8707)")
    minted = get_token(as_meta, "incidents:read", prm["resource"])
    t = minted["json"]
    print(f"status {minted['status']}; token_type {t['token_type']}; scope \"{t['scope']}\"; expires_in {t['expires_in']}")
    token = t["access_token"]

    print("\n== 5. the same calls with the token")
    listed = post(mcp, "tools/list", {}, token)
    print(f"tools/list: status {listed['status']}; {len(listed['json']['result']['tools'])} tools")
    got = post(mcp, "tools/call", {"name": "get_incident", "arguments": {"id": "KES-INCIDENT-001"}}, token)
    print(f"get_incident: status {got['status']}; {got['json']['result']['structuredContent']['title']}")

    print("\n== 6. a write tool needs a scope this token lacks")
    write = post(mcp, "tools/call", {"name": "escalate_incident",
                                     "arguments": {"id": "KES-INCIDENT-001", "reason": "Relay queue still growing"}}, token)
    print(f"status {write['status']}; WWW-Authenticate: {hide(write['auth'])}")
    step_up = get_token(as_meta, "incidents:read incidents:write", prm["resource"])
    print(f"step-up token request: status {step_up['status']}; {hide(step_up['json'])}")

    print("\n== 7. what the server refuses")
    other = get_token(as_meta, "incidents:read", "https://billing.kestrel.example/mcp")
    wrong_aud = post(mcp, "tools/list", {}, other["json"]["access_token"])
    print(f"token for another audience: status {wrong_aud['status']}; {hide(wrong_aud['auth'])}")
    status, _, text = fetch(as_meta["token_endpoint"], "POST", {"content-type": "application/json"},
                            dumps({"grantType": "client_credentials", "clientId": "kestrel-agent"}))
    print(f"JSON token request: status {status}; {hide(json.loads(text))}")
    no_scope = get_token(as_meta, "", prm["resource"])
    print(f"token request without a scope: status {no_scope['status']}; {hide(no_scope['json'])}")
    # "__proto__" is on every plain JavaScript object, so an object is no client list there.
    nobody = get_token(as_meta, "incidents:read", prm["resource"], "__proto__")
    print(f"unknown client, no secret: status {nobody['status']}; {hide(nobody['json'])}")
    mismatch = post(mcp, "tools/call", {"name": "get_incident", "arguments": {"id": "KES-INCIDENT-001"}}, token,
                    {"mcp-name": "list_incidents"})
    print(f"header and body disagree: status {mismatch['status']}; {hide(mismatch['json']['error'])}")
    version = post(mcp, "tools/list", {}, token, {"mcp-protocol-version": "2025-11-25"})
    print(f"header says 2025-11-25: status {version['status']}; {hide(version['json']['error'])}")
    evil = post(mcp, "tools/list", {}, token, {"origin": "https://evil.example"})
    print(f"foreign Origin: status {evil['status']}")
    status, headers, _ = fetch(mcp, "GET", {"authorization": f"Bearer {token}"})
    print(f"GET /mcp: status {status}; Allow: {headers.get('allow')}")
    server.shutdown()
# endregion session


if __name__ == "__main__":
    main()
