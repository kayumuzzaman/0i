import importlib.util
import json
import math
import runpy
from pathlib import Path
from types import ModuleType

import pytest

from bookrun.target import load

LAB = Path(__file__).resolve().parents[1]
target = load("index")
encode_chunk, count_tokens, estimate_cost = (
    target.encode_chunk,
    target.count_tokens,
    target.estimate_cost,
)
reference = runpy.run_path(str(LAB.parents[1] / "examples" / "04" / "tokenizer.py"))


def _helper(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(f"chapter04_{name}", LAB / f"{name}.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


VOCAB = _helper("vocab").load_vocab()
PRICES = _helper("prices").PRICES


def test_checkpoint_one_merges_by_rank():
    merges = [[97, 98], [256, 99]]
    assert encode_chunk([97, 98, 99], merges) == [257]
    assert encode_chunk([97, 98, 97, 98], merges) == [256, 256]
    assert encode_chunk([], merges) == []
    assert encode_chunk([97, 98, 99], [[98, 99], [97, 98]]) == [97, 256]
    ids = [97, 97, 97]
    assert encode_chunk(ids, [[97, 97]]) == [256, 97]
    assert ids == [97, 97, 97]


def test_checkpoint_two_counts_like_the_teaching_tokenizer():
    assert count_tokens("", VOCAB) == 0
    for text in [
        "The tokens",
        " the",
        "🦊",
        "日本語のテキスト",
        "a\n\n  b",
        "x = 42; // code",
        "Tokens are pieces of text. 日本語 🎉 " * 200,
    ]:
        assert count_tokens(text, VOCAB) == reference["count_tokens"](text, VOCAB), text
    with pytest.raises(TypeError):
        count_tokens(42, VOCAB)


def test_checkpoint_three_estimates_cost():
    price = {"input_per_mtok": 2.0, "output_per_mtok": 10.0}
    assert math.isclose(estimate_cost(1_000_000, 1_000_000, price), 12, abs_tol=1e-12)
    assert math.isclose(estimate_cost(1200, 300, price), 0.0054, abs_tol=1e-12)
    for n in [-1, 0.5, float("nan"), True]:
        with pytest.raises(ValueError):
            estimate_cost(n, 0, price)
        with pytest.raises(ValueError):
            estimate_cost(0, n, price)
    with pytest.raises(ValueError):
        estimate_cost(1, 1, {"input_per_mtok": -1.0, "output_per_mtok": 1.0})


def _money(value: float) -> str:
    return f"{value:.2f}"


def test_prices_mirror_their_dated_facts():
    facts = json.loads((LAB.parents[3] / "data" / "facts.json").read_text())
    for price in PRICES:
        fact = facts[price["fact"]]
        assert fact["checked"] == price["checked"]
        assert f"${_money(price['input_per_mtok'])} per million input tokens" in fact["value"]
        assert f"${_money(price['output_per_mtok'])} per million output tokens" in fact["value"]
