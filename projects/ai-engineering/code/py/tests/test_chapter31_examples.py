"""Tests for Chapter 31 examples (Python track)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "31"


def _load(name: str) -> Any:
    spec = importlib.util.spec_from_file_location(f"chapter31_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"chapter31_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.mark.parametrize("name", ["otel_export", "observability"])
def test_example_matches_recording(name: str) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout == recorded


def test_span_names_follow_the_conventions() -> None:
    mod = _load("otel_export")
    names = [s.name for s in mod.traced_request("t", False).spans]
    assert names == ["POST /ask", "retrieval", "chat llama3.2", "execute_tool get_ticket", "chat llama3.2"]


def test_values_are_encoded_the_otlp_json_way() -> None:
    mod = _load("otel_export")
    assert mod.any_value(11434) == {"intValue": "11434"}
    assert mod.any_value(True) == {"boolValue": True}
    assert mod.any_value(["stop"]) == {"arrayValue": {"values": [{"stringValue": "stop"}]}}


def test_one_valid_traces_data_object_per_line(tmp_path: Path) -> None:
    mod = _load("otel_export")
    text = mod.export_lines([mod.traced_request("a", False), mod.traced_request("b", True)])
    lines = text.splitlines()
    assert len(lines) == 2 and text.endswith("\n")
    assert all(mod.check_line(line) == [] for line in lines)
    span = json.loads(lines[1])["resourceSpans"][0]["scopeSpans"][0]["spans"][3]
    assert span["status"] == {"code": 2, "message": "get_ticket timed out after 5000 ms"}
    assert span["kind"] == 1
    out = tmp_path / "traces.jsonl"
    assert mod.main(["--out", str(out)]) == 0
    assert out.read_text(encoding="utf-8") == mod.export_lines(
        [mod.traced_request("001", False), mod.traced_request("002", True)]
    )


def test_a_broken_span_is_caught() -> None:
    mod = _load("otel_export")
    line = mod.export_lines([mod.traced_request("a", False)]).replace('"kind":3', '"kind":"SPAN_KIND_CLIENT"', 1)
    assert mod.check_line(line) == ["chat llama3.2: kind is not an integer"]


def test_first_unhealthy_stage_and_deterministic_sampling() -> None:
    mod = _load("observability")
    trace = {"spans": [{"name": "authorization", "status": "allow"}, {"name": "retrieval", "status": "timeout"},
                       {"name": "generation", "status": "skipped"}]}
    assert mod.failed_stage(trace) == "retrieval (timeout)"
    assert mod.head_sample("KES-TRACE-001") == mod.head_sample("KES-TRACE-001")
