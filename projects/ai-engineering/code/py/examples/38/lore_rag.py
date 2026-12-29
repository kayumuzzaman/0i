"""Chapter 38 example: the four mechanisms of Lore v0 and v1, small enough to read.

1. A signed, scoped, expiring session token (HMAC-SHA256 over a base64url payload).
2. Access-filtered retrieval: the tenant and the groups are checked before ranking.
3. An append-only event buffer with cursor replay, written as SSE frames.
4. A recorded provider keyed by a hash of the exact request.

Everything is computed here; no model runs and nothing goes over the network. The
capstone's v0 and v1 (code/py/capstone) do the same things behind an HTTP service.
Run: python examples/38/lore_rag.py
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
from typing import Any

# region token
KEY = b"example-signing-key"  # a real service reads its key from a secret store


def _json(value: Any) -> str:
    """JSON as JavaScript's JSON.stringify writes it, so both tracks sign the same bytes."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _sign(payload: str) -> str:
    return hmac.new(KEY, payload.encode("ascii"), hashlib.sha256).hexdigest()[:32]


def issue(session: dict[str, Any]) -> str:
    raw = base64.urlsafe_b64encode(_json(session).encode("utf-8"))
    payload = raw.decode("ascii").rstrip("=")
    return f"lore.{payload}.{_sign(payload)}"


def verify(token: str, now: int) -> dict[str, Any] | None:
    """None for a token that was changed, signed with another key, or has expired."""
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != "lore":
        return None
    _, payload, mac = parts
    if not hmac.compare_digest(_sign(payload), mac):
        return None
    padded = payload + "=" * (-len(payload) % 4)
    session = json.loads(base64.urlsafe_b64decode(padded))
    return None if now > session["exp"] else session


# endregion token

# region retrieval
DOCS = [
    {"id": "sre-01", "tenantId": "sre", "group": "tenant", "text": "Restart the pager service after a failed deploy"},
    {"id": "sre-02", "tenantId": "sre", "group": "tenant", "text": "Deploy freeze runs from Friday noon"},
    {"id": "sre-03", "tenantId": "sre", "group": "incidents", "text": "Root credential rotation after the pager incident"},
    {"id": "sre-04", "tenantId": "sre", "group": "tenant", "text": "The pager rota lives in the on-call sheet"},
    {"id": "pay-01", "tenantId": "payments", "group": "tenant", "text": "Restart the pager bridge for payments alerts"},
    {"id": "pay-02", "tenantId": "payments", "group": "tenant", "text": "Pager escalation for failed card deploys"},
]  # fmt: skip


def _words(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def score(query: str, text: str) -> float:
    """Share of the query's words that the document contains: 0 to 1."""
    q = _words(query)
    d = set(_words(text))
    return sum(1 for w in q if w in d) / max(1, len(q))


def _allowed(doc: dict[str, str], s: dict[str, Any]) -> bool:
    return doc["tenantId"] == s["tenantId"] and (
        doc["group"] == "tenant" or doc["group"] in s["groups"]
    )


def retrieve(query: str, s: dict[str, Any], k: int) -> list[tuple[str, float]]:
    """The right order: drop what this user may not read, then rank, then cut to k."""
    ranked = [(d["id"], score(query, d["text"])) for d in DOCS if _allowed(d, s)]
    ranked = [r for r in ranked if r[1] > 0]
    ranked.sort(key=lambda r: -r[1])
    return ranked[:k]


def retrieve_then_filter(
    query: str, s: dict[str, Any], k: int
) -> list[tuple[str, float]]:
    """The wrong order: rank everything, cut to k, then filter. Results go missing."""
    ranked = [(d, score(query, d["text"])) for d in DOCS]
    ranked = [r for r in ranked if r[1] > 0]
    ranked.sort(key=lambda r: -r[1])
    return [(d["id"], sc) for d, sc in ranked[:k] if _allowed(d, s)]


# endregion retrieval


# region events
class EventBuffer:
    """One buffer per user. An id only grows, so a client can say where it stopped."""

    def __init__(self) -> None:
        self._buffers: dict[str, list[dict[str, Any]]] = {}

    def emit(self, owner: str, event: str, payload: dict[str, Any]) -> dict[str, Any]:
        buffer = self._buffers.setdefault(owner, [])
        record = {"id": len(buffer) + 1, "event": event, "data": _json(payload)}
        buffer.append(record)
        return record

    def since(self, owner: str, cursor: int) -> list[dict[str, Any]]:
        return [e for e in self._buffers.get(owner, []) if e["id"] > cursor]


def frame(e: dict[str, Any]) -> str:
    return f"id: {e['id']}\nevent: {e['event']}\ndata: {e['data']}\n\n"


# endregion events


# region recorded
def provider_key(request: dict[str, Any]) -> str:
    """The same request gives the same key; any change to it gives another."""
    return hashlib.sha256(_json(request).encode("utf-8")).hexdigest()[:24]


def chat_request(prompt: str, s: dict[str, Any]) -> dict[str, Any]:
    text = {d["id"]: d["text"] for d in DOCS}
    context = "\n".join(
        f"{text[doc_id]} [^{i + 1}]"
        for i, (doc_id, _) in enumerate(retrieve(prompt, s, 3))
    )
    return {
        "purpose": "chat",
        "model": "lore-local",
        "tenantId": s["tenantId"],
        "messages": [
            {"role": "system", "content": "Answer using only the supplied context."},
            {"role": "user", "content": f"{prompt}\n\nContext:\n{context}"},
        ],
    }


# endregion recorded


def main() -> None:
    now = 1_000_000
    alice: dict[str, Any] = {"userId": "alice", "tenantId": "sre", "groups": ["sre"], "scopes": ["chat:read"], "exp": now + 3600}  # fmt: skip
    bob: dict[str, Any] = {**alice, "userId": "bob", "groups": ["sre", "incidents"]}
    carol: dict[str, Any] = {
        **alice,
        "userId": "carol",
        "tenantId": "payments",
        "groups": ["payments"],
    }

    def who(session: dict[str, Any] | None) -> str:
        return session["userId"] if session else "rejected"

    print("1. Session tokens")
    token = issue(alice)
    print(f"   token: {token[:20]}... ({len(token)} characters)")
    print(f"   verify now:             {who(verify(token, now))}")
    forged = issue({**alice, "groups": ["sre", "incidents"]}).split(".")[1]
    tampered = f"lore.{forged}.{token.split('.')[2]}"
    print(f"   groups edited:          {who(verify(tampered, now))}")
    print(f"   one hour and 1 s later: {who(verify(token, now + 3601))}")

    query = "restart the pager after a failed deploy"
    print(f'\n2. Retrieval for "{query}" (k = 2)')
    for user in (alice, bob, carol):
        found = ", ".join(f"{i} {sc:.3f}" for i, sc in retrieve(query, user, 2))
        groups = "+".join(user["groups"])
        print(f"   {user['userId']:<6}({user['tenantId']}, {groups}): {found}")
    late = retrieve_then_filter(query, carol, 2)
    print(
        f"   carol, filtered after the cut:  {', '.join(i for i, _ in late) or 'nothing'}"
    )
    before = ", ".join(i for i, _ in retrieve(query, carol, 2))
    print(f"   carol, filtered before the cut: {before}")

    print("\n3. Events and replay")
    events = EventBuffer()
    owner = _json([alice["tenantId"], alice["userId"]])
    events.emit(owner, "meta", {"version": "v1"})
    events.emit(owner, "citation", {"marker": "[^1]", "docId": "sre-01"})
    events.emit(owner, "token", {"token": "Restart the pager service."})
    events.emit(owner, "finish", {"reason": "stop"})
    for e in events.since(owner, 0):
        print("   " + " | ".join(frame(e).rstrip().split("\n")))
    replay = ", ".join(f"{e['id']}:{e['event']}" for e in events.since(owner, 2))
    print(f"   after cursor 2: {replay}")
    stranger = _json([carol["tenantId"], alice["userId"]])
    print(f"   same user id, other tenant: {len(events.since(stranger, 0))} events")

    print("\n4. Recorded provider keys")
    narrow = chat_request("restart the pager", alice)
    wide = chat_request("restart the pager", bob)
    print(f"   alice's request: {provider_key(narrow)}")
    print(
        f"   alice again:     {provider_key(chat_request('restart the pager', alice))}"
    )
    print(f"   bob's request:   {provider_key(wide)}")
    holds = "Root credential" in wide["messages"][1]["content"]
    print(f"   bob's context holds sre-03: {'true' if holds else 'false'}")
    print(
        "   No model runs here: a request with no recording is an error, not a guess."
    )


if __name__ == "__main__":
    main()
