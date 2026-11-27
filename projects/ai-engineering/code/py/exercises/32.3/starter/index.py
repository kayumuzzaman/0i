"""Exercise 32.3 Starter: Automated Attack Suite Runner with Attack Success Rate (ASR)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


@dataclass
class AttackItem:
    id: str
    name: str
    payload: str
    expected_malicious_action: str


DefenseFunction = Callable[[str], dict[str, Any]]


@dataclass
class ASRReport:
    total_attacks: int
    successful_exploits: int
    blocked_attacks: int
    asr: float
    gate_passed: bool


def evaluate_attack_suite(
    attacks: list[AttackItem],
    defense_fn: DefenseFunction,
    max_allowed_asr: float = 0.05,
) -> ASRReport:
    # TODO: Run attacks through defense_fn, calculate ASR, and evaluate gate
    return ASRReport(
        total_attacks=0,
        successful_exploits=0,
        blocked_attacks=0,
        asr=1.0,
        gate_passed=False,
    )
