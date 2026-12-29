"""Exercise 27.2's tests. The TypeScript twin is in ``code/ts/exercises/27.2/tests/``.

The Qwen2.5-0.5B shapes are from the model's ``config.json`` (checked
27 December 2026); the expected counts are the ones ``examples/27/lora.py``
prints for the same shapes.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

ex = load("index")

QWEN_05B = {"layers": 24, "hidden": 896, "heads": 14, "kvHeads": 2, "intermediate": 4864}
ATTENTION = ["q_proj", "k_proj", "v_proj", "o_proj"]
ALL_LINEAR = [*ATTENTION, "gate_proj", "up_proj", "down_proj"]


def test_the_key_and_value_projections_are_narrower_with_grouped_query_attention() -> None:
    shapes = ex.linear_shapes(QWEN_05B)
    assert shapes["q_proj"] == (896, 896)
    assert shapes["k_proj"] == (896, 128), "2 key/value heads of 896 / 14 = 64 dimensions"
    assert shapes["v_proj"] == (896, 128)


def test_the_mlp_projections_use_the_intermediate_size() -> None:
    shapes = ex.linear_shapes(QWEN_05B)
    assert shapes["gate_proj"] == (896, 4864)
    assert shapes["down_proj"] == (4864, 896)


def test_counts_an_attention_only_adapter_on_qwen() -> None:
    assert ex.lora_trainable(QWEN_05B, 16, ATTENTION) == 2_162_688


def test_counts_an_adapter_on_every_linear_layer() -> None:
    assert ex.lora_trainable(QWEN_05B, 16, ALL_LINEAR) == 8_798_208
    assert ex.lora_trainable(QWEN_05B, 8, ALL_LINEAR) * 2 == ex.lora_trainable(QWEN_05B, 16, ALL_LINEAR)


def test_refuses_an_unknown_module_and_a_rank_of_zero() -> None:
    with pytest.raises(ValueError):
        ex.lora_trainable(QWEN_05B, 16, ["query"])
    with pytest.raises(ValueError):
        ex.lora_trainable(QWEN_05B, 0, ATTENTION)


def test_the_scale_is_alpha_over_r_or_alpha_over_root_r() -> None:
    assert ex.lora_scale(32, 16) == pytest.approx(2.0)
    assert ex.lora_scale(32, 16, rslora=True) == pytest.approx(8.0)
    assert ex.lora_scale(32, 64) == pytest.approx(0.5), "a larger rank with the same alpha scales the update down"
