import json
import os
from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load

ex = load("index")


def config(tmp_path: Path, thresholds: Any, name: str = "router.json") -> Path:
    path = tmp_path / name
    path.write_text(json.dumps({"thresholds": thresholds}))
    return path


def test_shipped_router_json_holds_the_defaults():
    shipped = Path(os.environ["BOOK_TARGET"]) / "router.json"
    assert ex.load_thresholds(shipped) == ex.DEFAULTS


def test_reads_thresholds_which_changes_routing(tmp_path: Path):
    tuned = {"low": 0.1, "medium": 0.3, "high": 0.6}
    loaded = ex.load_thresholds(config(tmp_path, tuned))
    assert loaded == tuned
    assert ex.route(0.35) == "low"
    assert ex.route(0.35, loaded) == "medium"
    assert ex.route(0.65, loaded) == "high"
    assert ex.route(0.05, loaded) == "none"


def test_accepts_equal_thresholds_and_range_ends(tmp_path: Path):
    edge = {"low": 0, "medium": 0.5, "high": 0.5}
    assert ex.load_thresholds(config(tmp_path, edge, "a.json")) == edge
    ones = {"low": 1, "medium": 1, "high": 1}
    assert ex.load_thresholds(config(tmp_path, ones, "b.json")) == ones


@pytest.mark.parametrize(
    "bad",
    [
        {"low": 0.5, "medium": 0.2, "high": 0.8},
        {"low": 0.2, "medium": 0.9, "high": 0.8},
        {"low": -0.1, "medium": 0.5, "high": 0.8},
        {"low": 0.2, "medium": 0.5, "high": 1.5},
        {"low": 0.2, "medium": 0.5},
        {"low": "0.2", "medium": 0.5, "high": 0.8},
        {"low": True, "medium": True, "high": True},
        None,
    ],
)
def test_rejects_bad_thresholds(tmp_path: Path, bad: Any):
    with pytest.raises(ValueError):
        ex.load_thresholds(config(tmp_path, bad))
