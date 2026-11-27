"""Exercise 29.1 Solution: Behavioral Perturbation Suite & Flip Rate Tester."""

from __future__ import annotations

import re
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
    perturbations: list[str] = []

    # 1. Casing perturbation
    perturbations.append(text.upper())

    # 2. Whitespace perturbation
    cleaned_spaces = re.sub(r"\s+", "  ", text)
    perturbations.append(f"   {cleaned_spaces}   ")

    # 3. Typo perturbation
    if "the" in text.lower():
        perturbations.append(re.sub(r"\bthe\b", "teh", text, flags=re.IGNORECASE))
    else:
        perturbations.append(f"{text} .")

    # 4. Irrelevant preamble
    perturbations.append(f"Hello support team, please note that: {text}")

    return perturbations


def measure_robustness(
    text: str, classifier: ClassifierFn, max_allowed_flip_rate: float = 0.25
) -> PerturbationResult:
    original_label = classifier(text)
    variants = generate_perturbations(text)

    flipped = sum(1 for v in variants if classifier(v) != original_label)
    flip_rate = flipped / len(variants) if variants else 0.0

    return PerturbationResult(
        original_text=text,
        original_label=original_label,
        total_perturbations=len(variants),
        flipped_count=flipped,
        flip_rate=round(flip_rate, 2),
        is_robust=flip_rate <= max_allowed_flip_rate,
    )
