"""Exercise 26.3: VAD Energy Threshold.

Computes RMS energy of audio buffer and evaluates against energy threshold.
"""

from __future__ import annotations

import math
from typing import TypedDict


class VadEnergyResult(TypedDict):
    isSpeech: bool
    rms: float


def compute_vad_energy(
    samples: list[float], threshold: float = 0.05
) -> VadEnergyResult:
    if not samples:
        return {"isSpeech": False, "rms": 0.0}

    sum_squares = sum(x * x for x in samples)
    rms = round(math.sqrt(sum_squares / len(samples)), 4)
    is_speech = rms > threshold

    return {
        "isSpeech": is_speech,
        "rms": rms,
    }
