"""Exercise 26.2: Interruption Detector.

Evaluates incoming audio frame energy against assistant speech state.
"""

from __future__ import annotations

import math
from typing import TypedDict


class InterruptionResult(TypedDict):
    interrupt: bool
    cancelPlayback: bool
    rms: float


def detect_interruption(
    audio_frame: list[float],
    assistant_speaking: bool,
    energy_threshold: float = 0.05,
) -> InterruptionResult:
    if not audio_frame:
        return {"interrupt": False, "cancelPlayback": False, "rms": 0.0}

    sum_squares = sum(x * x for x in audio_frame)
    rms = round(math.sqrt(sum_squares / len(audio_frame)), 4)
    is_speech = rms > energy_threshold

    if assistant_speaking and is_speech:
        return {
            "interrupt": True,
            "cancelPlayback": True,
            "rms": rms,
        }

    return {
        "interrupt": False,
        "cancelPlayback": False,
        "rms": rms,
    }
