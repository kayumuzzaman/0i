"""Tests for the Chapter 38 example: tokens, filtered retrieval, replay, recorded keys."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "38" / "lore_rag.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("lore_rag_38", EXAMPLE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_output_matches_the_recording_and_the_typescript_track() -> None:
    out = subprocess.run(
        [sys.executable, str(EXAMPLE)], capture_output=True, text=True, check=True
    ).stdout
    assert out == EXAMPLE.with_suffix(".txt").read_text(encoding="utf-8")
    ts = EXAMPLE.parents[3] / "ts" / "examples" / "38" / "lore_rag.txt"
    assert out == ts.read_text(encoding="utf-8")


def test_a_changed_or_expired_token_is_rejected() -> None:
    m = _load()
    alice = {
        "userId": "alice",
        "tenantId": "sre",
        "groups": ["sre"],
        "scopes": [],
        "exp": 60,
    }
    token = m.issue(alice)
    assert m.verify(token, 0)["userId"] == "alice"
    _, payload, mac = token.split(".")
    other = m.issue({**alice, "groups": ["admin"]}).split(".")[1]
    assert m.verify(f"lore.{other}.{mac}", 0) is None
    assert m.verify(f"lore.{payload}.{mac}", 61) is None


def test_filtering_happens_before_the_cut() -> None:
    m = _load()
    carol = {"userId": "c", "tenantId": "payments", "groups": ["payments"], "exp": 9}
    query = "restart the pager after a failed deploy"
    assert [i for i, _ in m.retrieve(query, carol, 2)] == ["pay-01", "pay-02"]
    assert m.retrieve_then_filter(query, carol, 2) == []
