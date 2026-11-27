"""Exercise 28.3: Roofline Model Arithmetic Intensity & Bound Classifier.

Analyzes GPU memory vs compute bottlenecks and calculates achievable performance.
"""

from __future__ import annotations

from typing import Literal, TypedDict


class RooflineAnalysis(TypedDict):
    arithmeticIntensity: float
    ridgePointIntensity: float
    bound: Literal["memory-bound", "compute-bound"]
    achievableTflops: float
    efficiencyPercent: float
    arithmetic_intensity: float
    ridge_point_intensity: float
    achievable_tflops: float
    efficiency_percent: float


def analyze_roofline(
    gpu: dict[str, float],
    workload: dict[str, float],
) -> dict[str, float | str]:
    peak_tflops = float(gpu.get("peakTflops") or gpu.get("peak_tflops") or 0.0)
    bandwidth_gb = float(
        gpu.get("memoryBandwidthGbPerSec") or gpu.get("memory_bandwidth_gb_per_sec") or 0.0
    )

    total_flops = float(workload.get("totalFlops") or workload.get("total_flops") or 0.0)
    total_bytes = float(workload.get("totalBytes") or workload.get("total_bytes") or 0.0)

    if peak_tflops <= 0.0 or bandwidth_gb <= 0.0:
        raise ValueError("GPU specifications must be positive")
    if total_flops <= 0.0 or total_bytes <= 0.0:
        raise ValueError("Workload FLOPs and bytes must be positive")

    arithmetic_intensity = total_flops / total_bytes
    ridge_point_intensity = (peak_tflops * 1000.0) / bandwidth_gb

    is_memory_bound = arithmetic_intensity < ridge_point_intensity
    bound = "memory-bound" if is_memory_bound else "compute-bound"

    if is_memory_bound:
        achievable_tflops = (arithmetic_intensity * bandwidth_gb) / 1000.0
    else:
        achievable_tflops = peak_tflops

    efficiency_percent = (achievable_tflops / peak_tflops) * 100.0

    return {
        "arithmeticIntensity": arithmetic_intensity,
        "ridgePointIntensity": ridge_point_intensity,
        "bound": bound,
        "achievableTflops": achievable_tflops,
        "efficiencyPercent": efficiency_percent,
        "arithmetic_intensity": arithmetic_intensity,
        "ridge_point_intensity": ridge_point_intensity,
        "achievable_tflops": achievable_tflops,
        "efficiency_percent": efficiency_percent,
    }


analyzeRoofline = analyze_roofline
