"""Tests for Exercise 26.3: VAD Energy Threshold."""

from __future__ import annotations

import math

from bookrun.target import load

ex = load("index")


def test_classifies_silence_below_threshold() -> None:
    silence = [0.01, -0.01, 0.005, 0.0]
    res = ex.compute_vad_energy(silence, 0.05)
    assert res["isSpeech"] is False
    assert res["rms"] < 0.05
    assert math.isclose(res["rms"], 0.0075, rel_tol=1e-2)


def test_classifies_speech_above_threshold() -> None:
    speech = [0.2, 0.3, -0.25, -0.3]
    res = ex.compute_vad_energy(speech, 0.05)
    assert res["isSpeech"] is True
    assert res["rms"] > 0.05
    assert math.isclose(res["rms"], 0.2658, rel_tol=1e-2)


def test_respects_custom_threshold() -> None:
    frame = [0.08, -0.08]
    assert ex.compute_vad_energy(frame, 0.05)["isSpeech"] is True
    assert ex.compute_vad_energy(frame, 0.10)["isSpeech"] is False


def test_handles_empty_samples() -> None:
    res = ex.compute_vad_energy([], 0.05)
    assert res["isSpeech"] is False
    assert res["rms"] == 0.0
