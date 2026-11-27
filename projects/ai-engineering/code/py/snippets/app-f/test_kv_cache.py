"""Offline test for the Appendix F KV-cache drill (no model, no key)."""

import runpy
from pathlib import Path
from typing import TypedDict


class KvCache(TypedDict):
    k: list[list[float]]
    v: list[list[float]]


decode_step = runpy.run_path(str(Path(__file__).with_name("kv_cache.py")))["decode_step"]


def test_single_cached_key_returns_its_value():
    cache: KvCache = {"k": [], "v": []}
    out: list[float] = decode_step([1, 0], [1, 0], [0.2, 0.8], cache)
    assert len(out) == 2
    assert out[0] == 0.2
    assert out[1] == 0.8
    assert cache["k"] == [[1, 0]]
    assert cache["v"] == [[0.2, 0.8]]


def test_two_cached_keys_are_weighted():
    cache: KvCache = {"k": [], "v": []}
    decode_step([1, 0], [1, 0], [0.2, 0.8], cache)
    out: list[float] = decode_step([0, 1], [0, 1], [0.9, 0.1], cache)
    assert len(out) == 2
    assert all(-1 <= x <= 1 for x in out)
    assert round(out[0], 3) == 0.669
    assert round(out[1], 3) == 0.331
    assert len(cache["k"]) == 2
