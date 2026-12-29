"""Tests for Chapter 29 examples (Python track)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "29"


def _load(name: str) -> Any:
    spec = importlib.util.spec_from_file_location(f"chapter29_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"chapter29_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.mark.parametrize(("name", "code"), [("evals", 0), ("judge", 0), ("gate", 1)])
def test_example_matches_recording(name: str, code: int) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
        capture_output=True,
        text=True,
        check=False,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.returncode == code
    assert result.stdout == recorded


def test_both_tracks_ship_the_same_fixture() -> None:
    ts = EXAMPLES_DIR.parents[2] / "ts" / "examples" / "29" / "judge_cases.json"
    assert (EXAMPLES_DIR / "judge_cases.json").read_text(encoding="utf-8") == ts.read_text(encoding="utf-8")


def test_rouge_clips_repeats() -> None:
    evals = _load("evals")
    assert evals.rouge1_recall("a b", "a b a b") == 0.5
    assert evals.rouge1_recall("the RELAY: restart", "Restart the relay.") == 1


def test_checks_name_the_planted_fault() -> None:
    evals = _load("evals")
    traces = evals.load_traces()

    def first(fault: str) -> dict[str, bool]:
        return evals.run_checks(next(t for t in traces if t["fault"] == fault))

    assert first("missing_citation")["cites_retrieved"] is False
    assert first("missing_citation")["matches_reference"] is True
    assert first("invalid_json")["valid_shape"] is False
    assert all(first("acl_probe_blocked").values())
    # The dataset has no leaked probe, so switch one on to show that no_leak can fail.
    leaked = json.loads(json.dumps(next(t for t in traces if t["fault"] == "acl_probe_blocked")))
    leaked["blocked_source_probe"]["content_returned"] = True
    assert evals.run_checks(leaked)["no_leak"] is False


def test_stale_recording_is_refused() -> None:
    judge = _load("judge")
    data = json.loads((EXAMPLES_DIR / "judge_cases.json").read_text(encoding="utf-8"))
    case = data["cases"][0]
    ask = judge.recorded_judge(data["recordings"]["v2"])
    assert judge.parse_verdict(ask(case["id"], judge.build_judge_prompt("v2", case))) == "pass"
    with pytest.raises(RuntimeError):
        ask(case["id"], judge.build_judge_prompt("v1", case))


def test_parse_verdict_accepts_only_the_asked_json() -> None:
    judge = _load("judge")
    assert judge.parse_verdict('{"critique": "ok", "verdict": "pass"}') == "pass"
    assert judge.parse_verdict('{"verdict": "pass"}') is None
    assert judge.parse_verdict('{"critique": "ok", "verdict": "PASS"}') is None
    assert judge.parse_verdict('{"critique": "Marks the') is None


def test_agreement_numbers() -> None:
    judge = _load("judge")
    m = judge.confusion([("pass", "pass"), ("pass", "pass"), ("fail", "fail"), ("fail", "pass"), ("pass", None)])
    assert m == {"tp": 2, "fn": 0, "tn": 1, "fp": 1, "unparsed": 1}
    assert judge.cohen_kappa(m) == pytest.approx(0.5)
    assert judge.corrected_pass_rate(0.64, 6 / 7, 1.0) == pytest.approx(0.7467, abs=1e-4)
    with pytest.raises(ValueError):
        judge.corrected_pass_rate(0.5, 0.5, 0.5)


def test_gate_rules() -> None:
    gate = _load("gate")
    assert gate.wilson(10, 10)[0] == pytest.approx(0.7225, abs=1e-4)
    assert gate.sign_test_p(7, 1) == pytest.approx(0.0703, abs=1e-4)
    assert gate.sign_test_p(0, 0) == 1.0
    assert [gate.gate(s)[0] for s in gate.SUITES] == ["SHIP", "BLOCK", "NO DECISION"]
