"""Step 3a: the training configuration, and the arithmetic you should do before you run it.

Everything here is plain Python and runs anywhere. ``train.py`` reads
``TRAIN`` and passes it to TRL and PEFT.

The model is ``Qwen/Qwen2.5-0.5B-Instruct`` (Apache-2.0 licence, 0.49B
parameters; model card and ``config.json`` checked 27 December 2026). Its
shapes are below, from that ``config.json``. The hyperparameters are starting
points, not tuned values: the learning rate of 1e-4 is the one TRL's SFT
documentation suggests for adapters; the rank, alpha, epochs and batch size
are this book's choices, and the project's exercise is to change them and
measure.

The memory estimate counts weights, gradients and optimiser state only. It
leaves out activations, which grow with the batch size and the sequence
length, and the framework's own overhead, so a real run needs more. It is a
check that a set-up is in the right range, not a promise that it fits.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

MODEL_ID = "Qwen/Qwen2.5-0.5B-Instruct"

#: From the model's config.json: num_hidden_layers, hidden_size,
#: num_attention_heads, num_key_value_heads, intermediate_size, vocab_size.
QWEN25_05B = {"layers": 24, "hidden": 896, "heads": 14, "kvHeads": 2, "intermediate": 4864, "vocab": 151936}

ALL_LINEAR = ("q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj")


@dataclass(frozen=True)
class TrainConfig:
    model_id: str = MODEL_ID
    r: int = 16
    lora_alpha: int = 32
    lora_dropout: float = 0.05
    target_modules: tuple[str, ...] = field(default=ALL_LINEAR)
    learning_rate: float = 1e-4
    epochs: int = 2
    batch_size: int = 8
    grad_accum: int = 2
    max_length: int = 512
    seed: int = 20261227
    output_dir: str = "out/kestrel-triage-lora"


TRAIN = TrainConfig()


def linear_shapes(c: dict[str, int]) -> dict[str, tuple[int, int]]:
    head_dim = c["hidden"] // c["heads"]
    kv = c["kvHeads"] * head_dim
    return {
        "q_proj": (c["hidden"], c["hidden"]),
        "k_proj": (c["hidden"], kv),
        "v_proj": (c["hidden"], kv),
        "o_proj": (c["hidden"], c["hidden"]),
        "gate_proj": (c["hidden"], c["intermediate"]),
        "up_proj": (c["hidden"], c["intermediate"]),
        "down_proj": (c["intermediate"], c["hidden"]),
    }


def total_params(c: dict[str, int]) -> int:
    """Linear weights, q/k/v biases, two norms a layer, the final norm, one tied embedding."""
    shapes = linear_shapes(c)
    per_layer = sum(i * o for i, o in shapes.values())
    per_layer += shapes["q_proj"][1] + shapes["k_proj"][1] + shapes["v_proj"][1] + 2 * c["hidden"]
    return c["layers"] * per_layer + c["hidden"] + c["vocab"] * c["hidden"]


def lora_trainable(c: dict[str, int], r: int, targets: tuple[str, ...]) -> int:
    shapes = linear_shapes(c)
    return c["layers"] * sum(r * (shapes[t][0] + shapes[t][1]) for t in targets)


def optimiser_steps(examples: int, cfg: TrainConfig) -> int:
    """Optimiser steps for the whole run: one per effective batch, the last one partial."""
    per_epoch = math.ceil(examples / (cfg.batch_size * cfg.grad_accum))
    return per_epoch * cfg.epochs


def linear_weights(c: dict[str, int]) -> int:
    """The weights of every linear layer: the part of the model QLoRA stores in 4 bits."""
    return c["layers"] * sum(i * o for i, o in linear_shapes(c).values())


def memory_gb(c: dict[str, int], cfg: TrainConfig, linear_bytes: float) -> float:
    """Weights, gradients and AdamW state for a frozen base and a trained adapter, in GB.

    ``linear_bytes`` is what one weight of a linear layer costs: 2 for a bf16
    base (LoRA) or 4.127 / 8 for NF4 with double quantisation (QLoRA).
    bitsandbytes quantises only the linear layers; the embedding, the norms and
    the biases stay in bf16 at 2 bytes. Each adapter parameter costs 16 bytes:
    a bf16 weight and gradient, an fp32 master copy and two fp32 moments.
    """
    linear = linear_weights(c)
    adapter = lora_trainable(c, cfg.r, cfg.target_modules)
    return (linear * linear_bytes + (total_params(c) - linear) * 2 + adapter * 16) / 1e9


def main() -> None:
    from data import load_tickets, prepare

    n = len(prepare(load_tickets())["train"])
    total = total_params(QWEN25_05B)
    adapter = lora_trainable(QWEN25_05B, TRAIN.r, TRAIN.target_modules)
    print(f"model: {TRAIN.model_id}, {total:,} parameters")
    print(f"adapter: r={TRAIN.r}, alpha={TRAIN.lora_alpha}, {len(TRAIN.target_modules)} modules a layer, "
          f"{adapter:,} trainable ({100 * adapter / total:.2f}%)")
    print(f"data: {n} training records; {optimiser_steps(n, TRAIN)} optimiser steps "
          f"({TRAIN.epochs} epochs, effective batch {TRAIN.batch_size * TRAIN.grad_accum})")
    print(f"memory before activations: {memory_gb(QWEN25_05B, TRAIN, 2):.2f} GB with a bf16 base, "
          f"{memory_gb(QWEN25_05B, TRAIN, 4.127 / 8):.2f} GB with an NF4 base")


if __name__ == "__main__":
    main()
