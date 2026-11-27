"""Exercise 27.2: LoRA Parameter and Memory Calculator.

Computes base vs adapter parameters, compression ratio, and adapter scaling.
"""

from __future__ import annotations

from typing import TypedDict


class LoraConfig(TypedDict, total=False):
    dIn: int
    dOut: int
    r: int
    alpha: float
    targetModules: int
    d_in: int
    d_out: int
    target_modules: int


class LoraStats(TypedDict):
    baseParams: int
    adapterParams: int
    paramReductionPercent: float
    scalingFactor: float


def compute_lora_stats(config: dict[str, int | float]) -> dict[str, int | float]:
    d_in = int(config.get("dIn") or config.get("d_in") or 0)
    d_out = int(config.get("dOut") or config.get("d_out") or 0)
    r = int(config.get("r") or 0)
    alpha = float(config.get("alpha") or 0.0)
    modules = int(config.get("targetModules") or config.get("target_modules") or 1)

    if d_in <= 0 or d_out <= 0 or r <= 0:
        raise ValueError("Dimensions and rank must be positive")

    base_params = d_in * d_out * modules
    adapter_params = (d_in * r + r * d_out) * modules
    param_reduction_percent = ((base_params - adapter_params) / base_params) * 100.0
    scaling_factor = alpha / r

    return {
        "base_params": base_params,
        "adapter_params": adapter_params,
        "param_reduction_percent": param_reduction_percent,
        "scaling_factor": scaling_factor,
    }
