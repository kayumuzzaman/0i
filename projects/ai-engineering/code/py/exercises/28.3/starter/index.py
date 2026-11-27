"""Exercise 28.3: Roofline Model Arithmetic Intensity & Bound Classifier.

Starter template.
"""

from __future__ import annotations


def analyze_roofline(
    _gpu: dict[str, float],
    _workload: dict[str, float],
) -> dict[str, float | str]:
    # TODO: Calculate arithmetic intensity, ridge point, bound classification, achievable TFLOPs and efficiency
    return {
        "arithmeticIntensity": 0.0,
        "ridgePointIntensity": 0.0,
        "bound": "memory-bound",
        "achievableTflops": 0.0,
        "efficiencyPercent": 0.0,
        "arithmetic_intensity": 0.0,
        "ridge_point_intensity": 0.0,
        "achievable_tflops": 0.0,
        "efficiency_percent": 0.0,
    }


analyzeRoofline = analyze_roofline
