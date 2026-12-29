"""Chapter 27's LoRA example: the arithmetic of an adapter, on a real model's shapes.

The shapes are those of ``Qwen/Qwen2.5-0.5B-Instruct``, read from its
``config.json`` (checked 27 December 2026): 24 layers, a hidden size of 896,
14 query heads and 2 key/value heads of 64 dimensions each, an MLP of 4,864,
a vocabulary of 151,936, biases on the query, key and value projections, and
the input embedding tied to the output layer. Nothing is downloaded and
nothing is trained: the example counts.

It prints

1. the model's parameter count, worked out from those shapes (the model card
   says 0.49B, and 0.36B without the embedding);
2. how many parameters a LoRA adapter trains, for three ranks and two choices
   of target modules;
3. the memory for weights, gradients and optimiser state in three set-ups
   (activations are left out, because they depend on the batch and the
   sequence length);
4. the scale an adapter's update is multiplied by;
5. a check, on small matrices, that a zero-initialised adapter changes nothing
   and that merging an adapter into the weight gives the same output as
   running it beside the weight.

Run it with ``uv run python examples/27/lora.py``. The output is recorded in
``lora.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import math

# region config
CONFIG = {
    "layers": 24,
    "hidden": 896,
    "heads": 14,
    "kv_heads": 2,
    "intermediate": 4864,
    "vocab": 151936,
}


def linear_shapes(c: dict[str, int]) -> dict[str, tuple[int, int]]:
    """(in, out) of every linear layer in one decoder layer."""
    head_dim = c["hidden"] // c["heads"]
    kv = c["kv_heads"] * head_dim
    return {
        "q_proj": (c["hidden"], c["hidden"]),
        "k_proj": (c["hidden"], kv),
        "v_proj": (c["hidden"], kv),
        "o_proj": (c["hidden"], c["hidden"]),
        "gate_proj": (c["hidden"], c["intermediate"]),
        "up_proj": (c["hidden"], c["intermediate"]),
        "down_proj": (c["intermediate"], c["hidden"]),
    }
# endregion config


def total_params(c: dict[str, int]) -> tuple[int, int]:
    shapes = linear_shapes(c)
    per_layer = sum(i * o for i, o in shapes.values())
    per_layer += shapes["q_proj"][1] + shapes["k_proj"][1] + shapes["v_proj"][1]  # q, k, v biases
    per_layer += 2 * c["hidden"]  # two RMSNorm weights
    body = c["layers"] * per_layer + c["hidden"]  # and the final norm
    embedding = c["vocab"] * c["hidden"]  # tied: the output layer reuses it
    return body + embedding, body


# region lora
def lora_params(c: dict[str, int], r: int, targets: list[str]) -> int:
    """A LoRA pair on a layer of shape (in, out) adds A (r x in) and B (out x r)."""
    shapes = linear_shapes(c)
    return c["layers"] * sum(r * (shapes[t][0] + shapes[t][1]) for t in targets)
# endregion lora


ATTENTION = ["q_proj", "k_proj", "v_proj", "o_proj"]
ALL_LINEAR = [*ATTENTION, "gate_proj", "up_proj", "down_proj"]
GB = 1e9


def matvec(m: list[list[float]], v: list[float]) -> list[float]:
    return [sum(a * b for a, b in zip(row, v, strict=True)) for row in m]


def matmul(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    return [[sum(a[i][k] * b[k][j] for k in range(len(b))) for j in range(len(b[0]))] for i in range(len(a))]


def fmt(v: list[float]) -> str:
    return "[" + ", ".join(f"{x:.4f}" for x in v) + "]"


def main() -> None:
    total, body = total_params(CONFIG)
    print("Qwen2.5-0.5B-Instruct, counted from its config")
    print(f"  parameters: {total:,} ({total / 1e9:.2f}B); without the embedding: {body:,} ({body / 1e9:.2f}B)")
    print()

    print("Trainable parameters of a LoRA adapter")
    print(f"  {'rank':>4}  {'targets':<20} {'trained':>12} {'share':>7}")
    for r in (8, 16, 64):
        for name, targets in (("attention (q,k,v,o)", ATTENTION), ("all linear layers", ALL_LINEAR)):
            n = lora_params(CONFIG, r, targets)
            print(f"  {r:>4}  {name:<20} {n:>12,} {100 * n / total:>6.2f}%")
    print()

    # region memory
    adapter = lora_params(CONFIG, 16, ALL_LINEAR)
    # Full fine-tuning with AdamW in mixed precision: a bf16 weight and gradient
    # (2 + 2 bytes), an fp32 master copy (4) and two fp32 moments (4 + 4).
    full = total * 16
    # LoRA: the frozen base in bf16 (2 bytes), the adapter with all 16 bytes.
    lora = total * 2 + adapter * 16
    # QLoRA: bitsandbytes stores only the linear layers' weights in NF4 with
    # double quantisation, 4 + 0.127 bits a weight (the QLoRA paper's figure);
    # the embedding, the norms and the biases stay in bf16.
    linear = CONFIG["layers"] * sum(i * o for i, o in linear_shapes(CONFIG).values())
    qlora = linear * 4.127 / 8 + (total - linear) * 2 + adapter * 16
    print("Memory for weights, gradients and optimiser state (no activations)")
    print(f"  full fine-tuning, AdamW, mixed precision: {full / GB:6.2f} GB")
    print(f"  LoRA r=16 on all linear layers, bf16 base: {lora / GB:6.2f} GB")
    print(f"  QLoRA r=16, NF4 base:                      {qlora / GB:6.2f} GB")
    # endregion memory
    print()

    # region scale
    r, alpha = 16, 32
    print("The scale on the adapter's update")
    print(f"  r={r}, lora_alpha={alpha}: alpha / r = {alpha / r:.2f}; with rsLoRA, alpha / sqrt(r) = {alpha / math.sqrt(r):.2f}")
    print(f"  doubling r to {2 * r} with the same alpha halves the scale to {alpha / (2 * r):.2f}")
    # endregion scale
    print()

    # region merge
    w = [[0.5, -1.0, 0.25], [1.5, 0.0, -0.5], [0.0, 2.0, 1.0], [-1.0, 0.5, 0.75]]  # out 4 x in 3
    a = [[0.1, 0.2, -0.3], [0.4, -0.1, 0.2]]  # r 2 x in 3
    x = [1.0, -2.0, 0.5]
    scale = 2.0
    zero_b = [[0.0, 0.0] for _ in range(4)]

    def with_adapter(b: list[list[float]]) -> list[float]:
        delta = matvec(b, matvec(a, x))
        return [y + scale * d for y, d in zip(matvec(w, x), delta, strict=True)]

    print("Merging, checked on a 4 x 3 weight with a rank-2 adapter")
    base = matvec(w, x)
    print(f"  base output:                {fmt(base)}")
    print(f"  with B = 0, as initialised: {fmt(with_adapter(zero_b))}")
    b = [[0.3, -0.2], [0.0, 0.5], [0.1, 0.1], [-0.4, 0.2]]  # B after some training
    side = with_adapter(b)
    ba = matmul(b, a)
    merged_w = [[w[i][j] + scale * ba[i][j] for j in range(3)] for i in range(4)]
    merged = matvec(merged_w, x)
    print(f"  adapter beside the weight:  {fmt(side)}")
    print(f"  merged into the weight:     {fmt(merged)}")
    same = all(abs(p - q) < 1e-12 for p, q in zip(side, merged, strict=True))
    print(f"  the same to 12 decimal places: {'yes' if same else 'no'}")
    # endregion merge


if __name__ == "__main__":
    main()
