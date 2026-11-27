"""Exercise 26.1: Audio Chunk Resampler.

Resamples PCM buffer length based on in_rate and out_rate.
"""

from __future__ import annotations

import math


def resample_audio_chunk(
    samples: list[float], in_rate: int, out_rate: int
) -> list[float]:
    if not samples or in_rate == out_rate:
        return list(samples)

    target_length = math.floor(len(samples) * (out_rate / in_rate))
    resampled: list[float] = [0.0] * target_length
    ratio = in_rate / out_rate

    for i in range(target_length):
        origin_pos = i * ratio
        idx0 = math.floor(origin_pos)
        idx1 = min(idx0 + 1, len(samples) - 1)
        fraction = origin_pos - idx0

        val = (1.0 - fraction) * samples[idx0] + fraction * samples[idx1]
        resampled[i] = round(val, 4)

    return resampled
