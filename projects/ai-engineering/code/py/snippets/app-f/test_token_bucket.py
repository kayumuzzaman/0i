"""Offline test for the Appendix F token-bucket drill."""

import runpy
from pathlib import Path

allow = runpy.run_path(str(Path(__file__).with_name("token_bucket.py")))["allow"]


def test_spends_the_burst_then_refills_at_the_stated_rate():
    state: dict[str, float] = {"tokens": 2.0, "last_ms": 0.0}
    assert allow(0, 1, 2, state) is True
    assert allow(100, 1, 2, state) is True
    assert allow(200, 1, 2, state) is False
    assert allow(1200, 1, 2, state) is True
    assert round(state["tokens"], 6) == 0.2


def test_never_lends_more_than_the_capacity():
    state: dict[str, float] = {"tokens": 0.0, "last_ms": 0.0}
    assert allow(10_000, 5, 2, state) is True
    assert state["tokens"] == 1
