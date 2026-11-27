"""Exercise 29.1 Starter: Behavioral Perturbation Suite & Flip Rate Tester."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

Label = Literal["incident", "feature_request", "general_inquiry"]
ClassifierFn = Callable[[str], Label]


@dataclass
class PerturbationResult:
    original_text: str
    original_label: str
    total_perturbations: int
    flipped_count: int
    flip_rate: float
    is_robust: bool


def generate_perturbations(text: str) -> list[str]:
    # TODO: Generate perturbations
    return []


def measure_robustness(
    text: str, classifier: ClassifierFn, max_allowed_flip_rate: float = 0.25
) -> PerturbationResult:
    # TODO: Compute flip rate
    return PerturbationResult(
        original_text=text,
        original_label=classifier(text),
        total_perturbations=0,
        flipped_count=0,
        flip_rate=0.0,
        is_robust=False,
    )
