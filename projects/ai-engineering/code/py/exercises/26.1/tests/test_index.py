"""Tests for Exercise 26.1: Audio Chunk Resampler."""

from __future__ import annotations

import math

from bookrun.target import load

ex = load("index")


def test_downsamples_48khz_pcm_to_16khz() -> None:
    input_samples = [math.sin((i / 480) * math.pi * 2) for i in range(480)]
    output = ex.resample_audio_chunk(input_samples, 48000, 16000)

    assert len(output) == 160
    assert output[0] == 0.0


def test_upsamples_16khz_pcm_to_24khz() -> None:
    input_samples = [0.5 if i % 2 == 0 else -0.5 for i in range(160)]
    output = ex.resample_audio_chunk(input_samples, 16000, 24000)

    assert len(output) == 240


def test_returns_identical_copy_when_rates_match_or_empty() -> None:
    assert ex.resample_audio_chunk([], 48000, 16000) == []
    same = [0.1, -0.2, 0.3]
    assert ex.resample_audio_chunk(same, 16000, 16000) == same


def test_interpolates_between_the_neighbours() -> None:
    assert ex.resample_audio_chunk([0.0, 1.0], 1, 2) == [0.0, 0.5, 1.0, 1.0]
    assert ex.resample_audio_chunk([0.0, 0.1, 0.2, 0.3], 2, 1) == [0.0, 0.2]
    assert ex.resample_audio_chunk([0.0, 1.0, 0.0], 2, 3) == [0.0, 0.6667, 0.6667, 0.0]
