"""Exercise 31.3 Solution: Sliding-Window Semantic Drift Detector."""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass
class DriftReport:
    window_distance: float
    alert: bool
    message: str


def detect_window_drift(
    baseline_centroid: list[float],
    current_window_vectors: list[list[float]],
    threshold: float = 0.2,
) -> DriftReport:
    if not current_window_vectors:
        return DriftReport(
            window_distance=0.0,
            alert=False,
            message="Window empty, no drift.",
        )

    dim = len(baseline_centroid)
    # Compute centroid of current window
    window_centroid = [0.0] * dim
    for vec in current_window_vectors:
        for i in range(dim):
            window_centroid[i] += vec[i]
    for i in range(dim):
        window_centroid[i] /= len(current_window_vectors)

    # Compute cosine distance
    dot = sum(a * b for a, b in zip(baseline_centroid, window_centroid))
    norm_a = sum(a * a for a in baseline_centroid)
    norm_b = sum(b * b for b in window_centroid)

    distance = 1.0
    if norm_a > 0 and norm_b > 0:
        sim = dot / (math.sqrt(norm_a) * math.sqrt(norm_b))
        distance = max(0.0, 1.0 - sim)

    window_distance = round(distance, 4)
    alert = window_distance > threshold

    message = (
        f"Semantic drift {window_distance} exceeds threshold {threshold}."
        if alert
        else f"Semantic drift {window_distance} within nominal bounds."
    )

    return DriftReport(
        window_distance=window_distance,
        alert=alert,
        message=message,
    )
