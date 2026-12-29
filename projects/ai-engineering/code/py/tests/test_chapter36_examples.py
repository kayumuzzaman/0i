"""Tests for Chapter 36 examples (Building AI Products & Human Handover)."""

import math
import runpy
import subprocess
import sys
from pathlib import Path


def test_chapter36_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "36"
        / "product_scoping.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "36"
        / "product_scoping.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_chapter36_handoff_needs_a_request_for_a_person() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "36" / "product_scoping.py"
    suite = runpy.run_path(str(script))["ProductScopingSuite"]()

    def asks(message: str) -> bool:
        return bool(suite.evaluate_turn_handoff("s", "u", message, 0.95, "draft").needs_handoff)

    for message in ["Can I talk to a person?", "I want to speak to an agent", "agent, please"]:
        assert asks(message), message
    for message in ["The agent crashed again", "Our user agent string is wrong", "Is this agentic workflow safe?", "How many people attend in person?", "Do I need an operator for Kafka?"]:
        assert not asks(message), message


def test_chapter36_loss_has_an_infinite_payback() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "36" / "product_scoping.py"
    suite = runpy.run_path(str(script))["ProductScopingSuite"]()
    eco = suite.calculate_economics(1000, 0.01, 10, 1200, 350)
    assert math.isclose(eco.monthly_savings, 1.67 - 256.5, abs_tol=0.005)
    assert eco.roi_percentage < 0
    assert eco.payback_months == math.inf


ROOT = Path(__file__).resolve().parents[1]


def _run(name: str) -> str:
    return subprocess.run(
        [sys.executable, str(ROOT / "examples" / "36" / f"{name}.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=ROOT,
    ).stdout


def test_new_chapter36_examples_match_recordings_and_the_typescript_track() -> None:
    for name in ("baseline_first", "threshold_choice", "value_test"):
        expected = (ROOT / "examples" / "36" / f"{name}.txt").read_text(encoding="utf-8")
        assert _run(name) == expected, name
        assert expected == (ROOT.parent / "ts" / "examples" / "36" / f"{name}.txt").read_text(
            encoding="utf-8"
        ), name


def test_the_baseline_never_reads_the_test_labels_to_predict() -> None:
    mod = runpy.run_path(str(ROOT / "examples" / "36" / "baseline_first.py"))
    ticket = {"subject": "Invoice shows twice", "body": "We were charged twice.", "labels": {"category": "bug"}}
    assert mod["rule_label"](ticket) == "billing"


def test_wilson_lower_bound_is_below_the_observed_share() -> None:
    mod = runpy.run_path(str(ROOT / "examples" / "36" / "threshold_choice.py"))
    assert round(mod["wilson_lower"](60, 63), 3) == 0.869
    assert mod["wilson_lower"](10, 10) < 1.0


def test_the_z_test_matches_the_standard_library() -> None:
    from statistics import NormalDist

    mod = runpy.run_path(str(ROOT / "examples" / "36" / "value_test.py"))
    _, z, p, _ = mod["two_proportion"](1560, 2400, 1680, 2400)
    assert math.isclose(p, 2 * (1 - NormalDist().cdf(z)), abs_tol=1e-6)
    assert mod["per_arm"](0.65, 0.70) == 1374
