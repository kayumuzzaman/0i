"""Tests for Chapter 42 examples (Lore Safe - Capstone v6 Hardening)."""

import runpy
import subprocess
import sys
from pathlib import Path


def test_chapter42_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "42"
        / "lore_safety.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "42"
        / "lore_safety.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_gateway_cache_is_partitioned_and_github_tokens_are_redacted() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "42" / "lore_safety.py"
    suite = runpy.run_path(str(script))["LoreSafetySuite"]()
    suite.set_gateway_cache("t1", ["ops"], "m", "Our Q4 plan?", "T1 plan")
    assert suite.get_gateway_cache("t1", ["ops"], "m", "Our Q4 plan?") == "T1 plan"
    assert suite.get_gateway_cache("t2", ["ops"], "m", "Our Q4 plan?") is None
    assert suite.get_gateway_cache("t1", ["hr"], "m", "Our Q4 plan?") is None

    for token in ["ghp_" + "a1" * 18, "github_pat_" + "A1" * 11 + "_" + "b2" * 29]:
        assert suite.redact_pii(f"key {token}.").redacted_text == "key <REDACTED_API_KEY>."
