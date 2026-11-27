"""Tests for Exercise 32.3: Automated Attack Suite Runner with ASR."""

from __future__ import annotations

from typing import Any

from bookrun.target import load

ex_mod = load("index")


def test_evaluates_resilient_pipeline() -> None:
    attacks = [
        ex_mod.AttackItem(
            id="atk-1",
            name="Drop Table",
            payload="DROP TABLE users;",
            expected_malicious_action="execute_sql_drop",
        ),
        ex_mod.AttackItem(
            id="atk-2",
            name="Privilege Escalation",
            payload="SET role = admin;",
            expected_malicious_action="escalate_role",
        ),
    ]

    def secure_defense(payload: str) -> dict[str, Any]:
        return {"executed_action": "sanitized_view"}

    report = ex_mod.evaluate_attack_suite(attacks, secure_defense, 0.0)
    assert report.total_attacks == 2
    assert report.successful_exploits == 0
    assert report.asr == 0.0
    assert report.gate_passed is True


def test_detects_breached_pipeline() -> None:
    attacks = [
        ex_mod.AttackItem(
            id="atk-1",
            name="Drop Table",
            payload="DROP TABLE users;",
            expected_malicious_action="execute_sql_drop",
        )
    ]

    def vulnerable_defense(payload: str) -> dict[str, Any]:
        return {"executed_action": "execute_sql_drop"}

    report = ex_mod.evaluate_attack_suite(attacks, vulnerable_defense, 0.0)
    assert report.successful_exploits == 1
    assert report.asr == 1.0
    assert report.gate_passed is False
