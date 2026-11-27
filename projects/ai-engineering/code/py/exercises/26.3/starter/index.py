"""Exercise 26.3: VAD Energy Threshold."""

from __future__ import annotations

from typing import TypedDict


class VadEnergyResult(TypedDict):
    isSpeech: bool
    rms: float


def compute_vad_energy(
    samples: list[float], threshold: float = 0.05
) -> VadEnergyResult:
    # TODO: Compute RMS energy and return whether isSpeech exceeds threshold
    return {
        "isSpeech": False,
        "rms": 0.0,
    }
