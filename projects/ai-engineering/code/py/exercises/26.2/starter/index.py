"""Exercise 26.2: Interruption Detector."""

from __future__ import annotations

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
    # TODO: Calculate RMS energy and trigger cancellation if user speaks during playback
    return {
        "interrupt": False,
        "cancelPlayback": False,
        "rms": 0.0,
    }
