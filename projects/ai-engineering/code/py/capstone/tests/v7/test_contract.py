# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""The OpenAPI contract of the capstone against the running service."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.routing import APIRoute

from bookrun.target import load
from capstone.tests._harness import NOW, TENANT, USER, auth, prepare

v7 = load("index")

CONTRACT = Path(__file__).resolve().parents[4] / "capstone" / "contract" / "openapi.json"
OPERATIONS: list[tuple[str, str, dict[str, Any]]] = [
    (method.upper(), path, operation)
    for path, methods in json.loads(CONTRACT.read_text(encoding="utf-8"))["paths"].items()
    for method, operation in methods.items()
]


def test_names_the_routes_that_the_service_has_and_no_other() -> None:
    app = prepare(v7, prompt="x", tokens=["y"]).app
    built = {(m, r.path) for r in app.routes if isinstance(r, APIRoute) for m in r.methods or ()}
    assert sorted((m, p) for m, p, _ in OPERATIONS) == sorted(built)


def test_names_the_scope_of_each_route_and_every_status_that_an_empty_call_gets() -> None:
    prepared = prepare(v7, prompt="x", tokens=["y"])

    def only(*scopes: str) -> str:
        return prepared.service.auth.create_session_token(
            USER, TENANT, access_groups=[], scopes=list(scopes), ttl_seconds=3600, now_seconds=NOW
        )

    for method, path, operation in OPERATIONS:

        def call(bearer: str, method: str = method, path: str = path) -> str:
            body: dict[str, Any] = {"json": {}} if method == "POST" else {}
            return str(prepared.client.request(method, path, headers=auth(bearer), **body).status_code)

        name = f"{method} {path}"
        assert call(prepared.token) in operation["responses"], name
        scopes: list[str] = operation.get("security", [{}])[0].get("session", [])
        if not scopes:
            continue
        assert {"401", "403"} <= set(operation["responses"]), name
        assert call("wrong") == "401", name
        assert call(only("no:scope")) == "403", name
        # The named scope is enough: the answer is about the empty body, not the token.
        assert call(only(*scopes)) not in ("401", "403"), name
