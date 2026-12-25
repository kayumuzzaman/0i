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
