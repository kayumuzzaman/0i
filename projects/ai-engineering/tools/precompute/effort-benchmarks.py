#!/usr/bin/env python3
"""
Precompute script for Chapter 8: Reasoning Models and Thinking
Writes authored EXAMPLE accuracy/cost/latency by reasoning effort for the playground (offline).
Outputs: assets/data/chapter08-{effort-accuracy,effort-cost,effort-latency}.js
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).parent.parent.parent
ASSETS_DATA = REPO_ROOT / "assets" / "data"
sys.path.insert(0, str(Path(__file__).parent))
from common import emit_js, guard_live  # noqa: E402


@dataclass
class EffortResult:
    model: str
    effort: str
    prompt_category: str
    accuracy: float
    cost_usd: float
    latency_ms: int
    reasoning_tokens: int
    output_tokens: int


# Prompt categories and test prompts for reasoning evaluation
PROMPT_CATEGORIES = {
    "math": [
        "What is 17 * 23? Show your work step by step.",
        "If a train leaves at 3:15 PM traveling at 60 mph and another leaves at 4:00 PM at 75 mph from the same station, when does the second catch up?",
        "Solve for x: 3x^2 - 12x + 9 = 0",
    ],
    "coding": [
        "Write a Python function to find the longest common subsequence of two strings.",
        "Implement a binary search tree with insert, delete, and find operations in TypeScript.",
        "Debug this code: it should return the nth Fibonacci number but has a bug.",
    ],
    "reasoning": [
        "You have 3 switches outside a room. One controls a light bulb inside. You can flip switches as much as you want but can only enter the room once. How do you determine which switch controls the bulb?",
        "A farmer has a wolf, a goat, and a cabbage. He must cross a river with a boat that holds only one item besides himself. The wolf eats the goat if left alone; the goat eats the cabbage if left alone. How does he get all across safely?",
    ],
    "planning": [
        "Plan a 3-day trip to Tokyo for a software engineer who likes ramen and tech museums. Include budget estimates.",
        "Design a system to process 1M events/second with exactly-once semantics. List the components and data flow.",
    ],
}


# Authored EXAMPLE data (R1, R11). Two anonymous example models stand in for a
# larger and a smaller reasoning model; no real model, price or benchmark is
# named. "none" means thinking off, where a model allows it. Cost is computed
# from the token counts at an EXAMPLE price, so it always agrees with them.
INPUT_TOKENS = {"math": 120, "coding": 300, "reasoning": 200, "planning": 250}
EXAMPLE_PRICES = {  # USD per million tokens (input, output); EXAMPLE values
    "example-large": (3.0, 15.0),
    "example-small": (0.5, 2.5),
}

# (model, effort, category, accuracy, latency_ms, reasoning_tokens, output_tokens)
_ROWS: list[tuple[str, str, str, float, int, int, int]] = [
    ("example-large", "none", "math", 0.70, 900, 0, 300),
    ("example-large", "none", "coding", 0.78, 1000, 0, 400),
    ("example-large", "none", "reasoning", 0.64, 950, 0, 350),
    ("example-large", "none", "planning", 0.72, 1300, 0, 600),
    ("example-large", "low", "math", 0.82, 1800, 800, 280),
    ("example-large", "low", "coding", 0.86, 1900, 700, 380),
    ("example-large", "low", "reasoning", 0.76, 2000, 900, 330),
    ("example-large", "low", "planning", 0.80, 2400, 1000, 580),
    ("example-large", "medium", "math", 0.90, 3400, 2400, 260),
    ("example-large", "medium", "coding", 0.92, 3300, 2000, 360),
    ("example-large", "medium", "reasoning", 0.86, 3800, 2600, 320),
    ("example-large", "medium", "planning", 0.84, 4300, 2800, 560),
    ("example-large", "high", "math", 0.94, 6800, 6000, 250),
    ("example-large", "high", "coding", 0.93, 6200, 5000, 350),
    ("example-large", "high", "reasoning", 0.91, 7400, 6500, 310),
    ("example-large", "high", "planning", 0.86, 8200, 7000, 550),
    ("example-small", "none", "math", 0.55, 400, 0, 300),
    ("example-small", "none", "coding", 0.62, 450, 0, 400),
    ("example-small", "none", "reasoning", 0.48, 420, 0, 350),
    ("example-small", "none", "planning", 0.60, 600, 0, 600),
    ("example-small", "low", "math", 0.68, 800, 900, 280),
    ("example-small", "low", "coding", 0.72, 850, 800, 380),
    ("example-small", "low", "reasoning", 0.60, 900, 1000, 330),
    ("example-small", "low", "planning", 0.66, 1100, 1100, 580),
    ("example-small", "medium", "math", 0.78, 1500, 2600, 260),
    ("example-small", "medium", "coding", 0.80, 1600, 2300, 360),
    ("example-small", "medium", "reasoning", 0.70, 1700, 2900, 320),
    ("example-small", "medium", "planning", 0.72, 2100, 3000, 560),
    ("example-small", "high", "math", 0.84, 3000, 6400, 250),
    ("example-small", "high", "coding", 0.84, 3100, 5600, 350),
    ("example-small", "high", "reasoning", 0.78, 3400, 7000, 310),
    ("example-small", "high", "planning", 0.74, 4000, 7500, 550),
]


def _cost(model: str, category: str, reasoning: int, output: int) -> float:
    price_in, price_out = EXAMPLE_PRICES[model]
    # Reasoning tokens are billed as output tokens, even when they stay hidden.
    return (INPUT_TOKENS[category] * price_in + (reasoning + output) * price_out) / 1_000_000


STATIC_EFFORT_DATA: list[EffortResult] = [
    EffortResult(m, e, c, a, _cost(m, c, r, o), lat, r, o) for m, e, c, a, lat, r, o in _ROWS
]


def run_reasoning_benchmarks(models: list[str], efforts: list[str]) -> list[EffortResult]:
    """Offline only: the authored EXAMPLE effort data. No provider calls."""
    return STATIC_EFFORT_DATA


def _by_model(data: list[EffortResult], field: str, digits: int) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, float]] = {}
    for model in sorted({d.model for d in data}):
        rows = [d for d in data if d.model == model]
        out[model] = {}
        for effort in sorted({d.effort for d in rows}):
            vals = [getattr(d, field) for d in rows if d.effort == effort]
            out[model][effort] = round(sum(vals) / len(vals), digits)
    return out


def generate_effort_accuracy_js(data: list[EffortResult]) -> str:
    return emit_js("CHAPTER_08_EFFORT_ACCURACY", _by_model(data, "accuracy", 3),
                   "mean accuracy (0-1) by model and reasoning effort for Chapter 8.", "effort-benchmarks.py")


def generate_effort_cost_js(data: list[EffortResult]) -> str:
    return emit_js("CHAPTER_08_EFFORT_COST", _by_model(data, "cost_usd", 6),
                   "mean cost in USD per request by model and reasoning effort for Chapter 8.", "effort-benchmarks.py")


def generate_effort_latency_js(data: list[EffortResult]) -> str:
    return emit_js("CHAPTER_08_EFFORT_LATENCY", _by_model(data, "latency_ms", 0),
                   "mean latency in ms by model and reasoning effort for Chapter 8.", "effort-benchmarks.py")


def main():
    parser = argparse.ArgumentParser(description="Precompute Chapter 8 effort data (EXAMPLE data, offline)")
    parser.add_argument("--output-dir", default=str(ASSETS_DATA), help="Output directory")
    args = parser.parse_args()
    guard_live("effort-benchmarks.py")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    results = run_reasoning_benchmarks([], [])
    for name, text in (
        ("chapter08-effort-accuracy.js", generate_effort_accuracy_js(results)),
        ("chapter08-effort-cost.js", generate_effort_cost_js(results)),
        ("chapter08-effort-latency.js", generate_effort_latency_js(results)),
    ):
        (output_dir / name).write_text(text, encoding="utf-8")
        print(f"Written: {name}")


if __name__ == "__main__":
    main()
