# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Test helpers for the Python capstone's real HTTP surfaces."""

from __future__ import annotations

import json
from dataclasses import dataclass
from types import ModuleType
from typing import Any

from fastapi.testclient import TestClient

NOW = 1_000_000
TENANT = "team_sre"
USER = "usr_alice"
# The probe signs the session and the service checks it, so both need this key.
SECRET_KEY = "test-signing-key"
ALL_SCOPES = [
    "chat:read",
    "events:read",
    "admin",
    "docs:write",
    "agent:run",
    "agent:approve",
    "tools:read",
    "tools:execute",
    "mcp:register",
    "sandbox:run",
    "media:read",
    "ambient:run",
    "evals:read",
    "telemetry:read",
    "privacy:admin",
    "ops:read",
    "ops:admin",
]


@dataclass
class Prepared:
    service: Any
    app: Any
    client: TestClient
    token: str
    request: Any
    key: str
    session: Any


def response(tokens: list[str], **overrides: Any) -> Any:
    from capstone.v0.index import ProviderResponse

    return ProviderResponse(
        provider=str(overrides.get("provider", "ollama_local")),
        model=str(overrides.get("model", "lore-local")),
        tokens=list(tokens),
        usage=dict(
            overrides.get(
                "usage", {"inputTokens": len(tokens), "outputTokens": len(tokens)}
            )
        ),
        retained=bool(overrides.get("retained", False)),
        metadata=dict(overrides.get("metadata", {})),
    )


def prepare(
    mod: ModuleType,
    *,
    prompt: str,
    tokens: list[str],
    scopes: list[str] | None = None,
    access_groups: list[str] | None = None,
    tenant_id: str = TENANT,
    provider_overrides: dict[str, Any] | None = None,
    extra: list[tuple[Any, Any]] | None = None,
    setup: Any = None,
) -> Prepared:
    tenant = tenant_id or TENANT
    probe = mod.create_service(secret_key=SECRET_KEY, clock=lambda: NOW)
    if setup:
        setup(probe)
    token = probe.auth.create_session_token(
        USER,
        tenant,
        access_groups=access_groups or ["tenant", "sre"],
        scopes=scopes or ALL_SCOPES,
        ttl_seconds=3600,
        now_seconds=NOW,
    )
    session = probe.auth.verify_session_token(token, NOW)
    hook = mod.ChatContextInput(prompt=prompt, tenant_id=tenant, session=session)
    context = probe.chat_context(hook)
    safe_prompt = probe.guard_input(hook)
    request = probe.build_chat_request(
        model="lore-local",
        prompt=safe_prompt,
        tenant_id=tenant,
        context=context.context,
    )
    key = mod.provider_key(request)
    fixtures = {key: response(tokens, **(provider_overrides or {}))}
    for req, resp in extra or []:
        fixtures[mod.provider_key(req)] = resp
    service = mod.create_service(
        secret_key=SECRET_KEY,
        clock=lambda: NOW,
        provider=mod.RecordedProvider(fixtures),
    )
    if setup:
        setup(service)
    app = mod.create_app(service)
    return Prepared(service, app, TestClient(app, base_url="http://localhost"), token, request, key, session)


def session_for(
    prepared: Prepared,
    user_id: str = USER,
    tenant_id: str = TENANT,
    access_groups: list[str] | None = None,
) -> str:
    """Another person's credential, to check what one user can see of another."""
    return prepared.service.auth.create_session_token(
        user_id,
        tenant_id,
        access_groups=access_groups or ["tenant", "sre"],
        scopes=ALL_SCOPES,
        ttl_seconds=3600,
        now_seconds=NOW,
    )


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def frames(body: str) -> list[dict[str, Any]]:
    out = []
    for chunk in body.split("\n\n"):
        chunk = chunk.strip()
        if not chunk:
            continue
        event = ""
        data = "{}"
        for line in chunk.splitlines():
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                data = line[6:]
        out.append({"event": event, "data": json.loads(data)})
    return out


def capabilities(client: TestClient) -> list[str]:
    return client.get("/capabilities").json()["capabilities"]
