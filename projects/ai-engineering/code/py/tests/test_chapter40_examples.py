"""Tests for the Chapter 40 example: the MCP endpoint's checks and the digest."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "40" / "lore_mcp.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("lore_mcp_40", EXAMPLE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["lore_mcp_40"] = module
    spec.loader.exec_module(module)
    return module


def test_output_matches_the_recording_and_the_typescript_track() -> None:
    out = subprocess.run(
        [sys.executable, str(EXAMPLE)], capture_output=True, text=True, check=True
    ).stdout
    assert out == EXAMPLE.with_suffix(".txt").read_text(encoding="utf-8")
    ts = EXAMPLE.parents[3] / "ts" / "examples" / "40" / "lore_mcp.txt"
    assert out == ts.read_text(encoding="utf-8")


def test_only_hashes_are_stored_and_expired_tokens_fail() -> None:
    m = _load()
    store = m.TokenStore()
    token = store.issue(m.TokenRecord("c", "t", [], 10))
    assert token not in store.by_hash
    assert store.verify(token, 9).client == "c"
    assert store.verify(token, 10) is None


def test_mirrored_headers_are_checked_before_a_tool_runs() -> None:
    m = _load()
    store = m.TokenStore()
    token = store.issue(m.TokenRecord("c", "t", ["tools:read"], 10))
    runs = {"n": 0}

    def tool(_a: dict[str, Any], _w: Any) -> int:
        runs["n"] += 1
        return runs["n"]

    tools = {"a": m.Tool("tools:read", tool)}
    meta: dict[str, Any] = {m.VERSION_KEY: m.VERSION, m.CAPS_KEY: {}}
    body: dict[str, Any] = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "a", "_meta": meta}}  # fmt: skip
    headers = {
        "Authorization": f"Bearer {token}",
        "MCP-Protocol-Version": m.VERSION,
        "Mcp-Method": "tools/call",
        "Mcp-Name": "b",
    }
    assert m.handle(headers, body, store, tools, 0)["status"] == 400
    assert runs["n"] == 0
    assert (
        m.handle({**headers, "Mcp-Name": "a"}, body, store, tools, 0)["status"] == 200
    )
    assert runs["n"] == 1


def test_a_digest_is_reused_only_for_the_same_tenant_groups_and_key() -> None:
    m = _load()
    digests = m.DigestStore()
    events = [{"source": "s", "summary": "x"}]
    digests.run("t", ["b", "a"], "k", events)
    assert digests.run("t", ["a", "b"], "k", events)["replay"] is True
    assert digests.run("u", ["a", "b"], "k", events)["replay"] is False
    assert digests.calls == 2
