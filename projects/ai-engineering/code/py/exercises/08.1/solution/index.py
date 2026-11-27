import json
import math
from pathlib import Path
from typing import Literal, TypedDict, cast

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

    Raise ValueError unless low, medium and high are all numbers (a bool is not
    a number here) with 0 <= low <= medium <= high <= 1.
    """
    config = cast(object, json.loads(Path(path).read_text(encoding="utf-8")))
    t = (
        cast(dict[str, object], config).get("thresholds")
        if isinstance(config, dict)
        else None
    )
    keys = ("low", "medium", "high")
    values = (
        [cast(dict[str, object], t).get(k) for k in keys] if isinstance(t, dict) else []
    )
    if len(values) != 3 or not all(
        isinstance(v, int | float) and not isinstance(v, bool) for v in values
    ):
        raise ValueError("low, medium and high must all be numbers")
    low, medium, high = (float(cast(float, v)) for v in values)
    if not 0 <= low <= medium <= high <= 1:
        raise ValueError("thresholds must satisfy 0 <= low <= medium <= high <= 1")
    return {"low": low, "medium": medium, "high": high}
