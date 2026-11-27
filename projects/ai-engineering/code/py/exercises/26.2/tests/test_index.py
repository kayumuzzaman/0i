"""Tests for Exercise 26.2: Interruption Detector."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_detects_interruption_during_playback() -> None:
    speech_frame = [0.2, -0.25, 0.3, -0.22]
    res = ex.detect_interruption(speech_frame, True, 0.05)
    assert res["interrupt"] is True
    assert res["cancelPlayback"] is True
    assert res["rms"] > 0.05


def test_ignores_background_noise_during_playback() -> None:
    silence_frame = [0.01, -0.01, 0.005, 0.0]
    res = ex.detect_interruption(silence_frame, True, 0.05)
    assert res["interrupt"] is False
    assert res["cancelPlayback"] is False


def test_does_not_interrupt_when_assistant_not_speaking() -> None:
    speech_frame = [0.2, -0.25, 0.3, -0.22]
    res = ex.detect_interruption(speech_frame, False, 0.05)
    assert res["interrupt"] is False
    assert res["cancelPlayback"] is False
    assert res["rms"] > 0.05


def test_handles_empty_frame() -> None:
    res = ex.detect_interruption([], True, 0.05)
    assert res["interrupt"] is False
    assert res["cancelPlayback"] is False
    assert res["rms"] == 0.0
