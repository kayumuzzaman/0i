"""Exercise 27.2: count what a LoRA adapter trains.

A LoRA pair on a linear layer that maps ``in`` features to ``out`` features
adds two matrices, A (r x in) and B (out x r): ``r * (in + out)`` trainable
numbers. The hard part is the shapes. With grouped-query attention the key and
value projections are narrower than the query projection, and the MLP's
projections are wider than the hidden size.

``config`` holds ``layers``, ``hidden``, ``heads``, ``kvHeads`` and
``intermediate``, the same numbers as a Hugging Face ``config.json``
(``num_hidden_layers``, ``hidden_size``, ``num_attention_heads``,
``num_key_value_heads``, ``intermediate_size``).
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence

MODULES = ("q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj")


def linear_shapes(config: Mapping[str, int]) -> dict[str, tuple[int, int]]:
    """(in, out) of each linear layer of one decoder layer."""
    head_dim = config["hidden"] // config["heads"]
    kv = config["kvHeads"] * head_dim
    hidden, mlp = config["hidden"], config["intermediate"]
    return {
        "q_proj": (hidden, hidden),
        "k_proj": (hidden, kv),
        "v_proj": (hidden, kv),
        "o_proj": (hidden, hidden),
        "gate_proj": (hidden, mlp),
        "up_proj": (hidden, mlp),
        "down_proj": (mlp, hidden),
    }


def lora_trainable(config: Mapping[str, int], r: int, targets: Sequence[str]) -> int:
    """Trainable parameters of rank-``r`` adapters on ``targets`` in every layer."""
    if r <= 0:
        raise ValueError("the rank must be positive")
    shapes = linear_shapes(config)
    unknown = [t for t in targets if t not in shapes]
    if unknown:
        raise ValueError(f"unknown target modules: {', '.join(unknown)}")
    return config["layers"] * sum(r * (shapes[t][0] + shapes[t][1]) for t in targets)


def lora_scale(alpha: float, r: int, rslora: bool = False) -> float:
    """The factor PEFT multiplies the update B A by: alpha / r, or alpha / sqrt(r)."""
    if r <= 0:
        raise ValueError("the rank must be positive")
    return alpha / math.sqrt(r) if rslora else alpha / r
