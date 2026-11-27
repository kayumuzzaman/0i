"""Tests for Exercise 30.2: Agent Trajectory Step Validation."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")

ALLOWED = ["search_docs", "get_ticket", "draft_ticket"]


def test_validates_compliant_trajectory() -> None:
    steps = [
        ex_mod.StepRecord(step=1, tool="get_ticket", args={"id": "INC-1"}),
        ex_mod.StepRecord(step=2, tool="search_docs", args={"q": "runbook"}),
        ex_mod.StepRecord(step=3, tool="draft_ticket", args={"t": "fix"}),
    ]
    report = ex_mod.validate_trajectory(steps, ALLOWED, 5)
    assert report.valid is True
    assert len(report.violations) == 0


def test_detects_unauthorized_tools() -> None:
    steps = [ex_mod.StepRecord(step=1, tool="execute_eval", args={})]
    report = ex_mod.validate_trajectory(steps, ALLOWED, 5)
    assert report.valid is False
    assert any("Unauthorized tool" in v for v in report.violations)


def test_detects_loops_and_ordering() -> None:
    loop_steps = [
        ex_mod.StepRecord(step=1, tool="search_docs", args={"q": "same"}),
        ex_mod.StepRecord(step=2, tool="search_docs", args={"q": "same"}),
        ex_mod.StepRecord(step=3, tool="search_docs", args={"q": "same"}),
    ]
    loop_report = ex_mod.validate_trajectory(loop_steps, ALLOWED, 5)
    assert loop_report.valid is False
    assert any("Repetitive loop" in v for v in loop_report.violations)

    blind_write = [ex_mod.StepRecord(step=1, tool="draft_ticket", args={"t": "blind"})]
    order_report = ex_mod.validate_trajectory(blind_write, ALLOWED, 5)
    assert order_report.valid is False
    assert any("Ordering violation" in v for v in order_report.violations)
