import math
from pathlib import Path
from typing import Literal, TypedDict

Effort = Literal["none", "low", "medium", "high"]


class Thresholds(TypedDict):
    low: float
    medium: float
    high: float


# The complexity (0 to 1) at which each effort level starts.
DEFAULTS: Thresholds = {"low": 0.2, "medium": 0.5, "high": 0.8}


def route(complexity: float, thresholds: Thresholds = DEFAULTS) -> Effort:
    """Route a complexity score to the highest level whose threshold it reaches."""
    if not math.isfinite(complexity) or not 0 <= complexity <= 1:
        raise ValueError("complexity must be a number from 0 to 1")
    if complexity >= thresholds["high"]:
        return "high"
    if complexity >= thresholds["medium"]:
        return "medium"
    if complexity >= thresholds["low"]:
        return "low"
    return "none"


def load_thresholds(path: Path) -> Thresholds:
    """Load the router's thresholds from a JSON config file such as router.json:

        {"thresholds": {"low": 0.2, "medium": 0.5, "high": 0.8}}

    This starter works, but it ignores the file and always returns DEFAULTS, so
    nobody can tune the router without editing code. YOUR CHANGE: read the file
    (the json module parses it) and return its thresholds. Raise ValueError
    (the wording is yours) unless low, medium and high are all numbers (a bool
    is not a number here) with 0 <= low <= medium <= high <= 1.
    """
    del path
    return DEFAULTS.copy()
