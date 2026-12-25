"""Tests for Chapter 33 examples (Privacy, Governance & Compliance)."""

import importlib.util
import runpy
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest


def test_chapter33_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "33"
        / "privacy_governance.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "33"
        / "privacy_governance.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_chapter33_output_claims_no_watermark_it_did_not_add() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "33" / "privacy_governance.py"
    result = subprocess.run(
        [sys.executable, str(script)], capture_output=True, text=True, check=True
    )
    assert "SYNTHID_VERIFIED" not in result.stdout
    assert "Watermark Status: none added" in result.stdout


def test_chapter33_redacts_a_fine_grained_github_token() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "33" / "privacy_governance.py"
    suite = runpy.run_path(str(script))["PrivacyGovernanceSuite"]()
    token = "github_pat_" + "A1" * 11 + "_" + "b2" * 29
    assert suite.redact_pii(token).redacted_text == "<REDACTED_API_KEY>"


def test_chapter33_fails_when_pairs_flip_in_opposite_directions() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "33" / "privacy_governance.py"
    spec = importlib.util.spec_from_file_location("chapter33_privacy", script)
    assert spec is not None and spec.loader is not None
    mod: Any = importlib.util.module_from_spec(spec)
    sys.modules["chapter33_privacy"] = mod
    spec.loader.exec_module(mod)
    suite = mod.PrivacyGovernanceSuite()
    pairs = [
        {"baseline": a, "counterfactual": b, "groupA": "male", "groupB": "female"}
        for a, b in (("John", "Jane"), ("Michael", "Michelle"))
    ]

    def by_name(name: str) -> bool:
        return name in ("John", "Michelle")

    res = suite.evaluate_counterfactual_fairness(by_name, pairs)
    assert (res.approval_rate_a, res.approval_rate_b) == (0.5, 0.5)
    assert res.disparate_impact_ratio == 1.0
    assert res.flipped_pairs == 2
    assert res.is_fair is False

    # No pair tested is no evidence of fairness.
    with pytest.raises(ValueError, match="no pairs"):
        suite.evaluate_counterfactual_fairness(by_name, [])
