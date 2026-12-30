"""Chapter 26: an energy voice activity detector on real PCM samples.

    python examples/26/vad.py

The audio is synthesised here, deterministically, so both tracks see the same
16-bit samples: room noise, a phrase, a 350 ms breath, a second phrase,
silence, and a 60 ms door click. Speech is a stand-in: harmonics with a
syllable-rate envelope, not a recording of a voice. The detector is the real
thing, the same shape as the one in front of every cascade.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

SAMPLE_RATE = 16_000  # what most speech recognisers want
FRAME = 320  # 20 ms at 16 kHz


# region signal
def noise_source(seed: int) -> Callable[[], float]:
    """Park-Miller minimal standard generator: exact in both languages."""
    state = [seed]

    def next_value() -> float:
        state[0] = (48271 * state[0]) % 2147483647
        return (state[0] / 2147483647) * 2 - 1

    return next_value


def synthesise() -> list[int]:
    seconds = 4.6
    n = round(seconds * SAMPLE_RATE)
    out = [0] * n
    noise = noise_source(2026)
    for i in range(n):
        t = i / SAMPLE_RATE
        x = 0.004 * noise()  # air conditioning
        speaking = 0.6 <= t < 1.8 or 2.15 <= t < 3.0
        if speaking:
            syllables = 0.55 + 0.45 * math.sin(2 * math.pi * 4 * t)  # about four a second
            voice = (math.sin(2 * math.pi * 140 * t) + 0.5 * math.sin(2 * math.pi * 280 * t)
                     + 0.25 * math.sin(2 * math.pi * 420 * t))
            x += 0.16 * syllables * voice
        if 3.9 <= t < 3.96:
            x += 0.3 * noise()  # a door click
        out[i] = max(-32768, min(32767, math.floor(x * 32767 + 0.5)))
    return out
# endregion signal


# region detector
def frame_dbfs(samples: list[int], start: int) -> float:
    """Root-mean-square level of one frame, in dB relative to full scale."""
    total = sum(s * s for s in samples[start:start + FRAME])
    rms = math.sqrt(total / FRAME)
    return -120.0 if rms == 0 else 20 * math.log10(rms / 32768)


@dataclass
class VadConfig:
    start_db: float  # a frame louder than this may start speech
    stop_db: float  # a frame quieter than this counts as silence (hysteresis)
    hangover_ms: int  # silence needed before the turn ends
    min_speech_ms: int  # shorter bursts are noise, not speech


def detect(samples: list[int], cfg: VadConfig) -> list[dict[str, int]]:
    """Returns speech segments and the moment each end-of-turn was decided."""
    frames = len(samples) // FRAME
    segments: list[dict[str, int]] = []
    start = last_loud = -1
    for f in range(frames):
        db = frame_dbfs(samples, f * FRAME)
        if start < 0:
            if db > cfg.start_db:
                start = last_loud = f
            continue
        if db > cfg.stop_db:
            last_loud = f
        if (f - last_loud) * 20 >= cfg.hangover_ms:
            if (last_loud + 1 - start) * 20 >= cfg.min_speech_ms:
                segments.append({"start_ms": start * 20, "end_ms": (last_loud + 1) * 20, "decided_ms": (f + 1) * 20})
            start = -1
    # The audio ended before the hang-over did: whatever was said so far is still speech.
    if start >= 0 and (last_loud + 1 - start) * 20 >= cfg.min_speech_ms:
        segments.append({"start_ms": start * 20, "end_ms": (last_loud + 1) * 20, "decided_ms": frames * 20})
    return segments
# endregion detector


# region main
def main() -> None:
    samples = synthesise()
    frames = len(samples) // FRAME
    print(f"{len(samples)} samples at {SAMPLE_RATE} Hz = {len(samples) / SAMPLE_RATE:g} s, {frames} frames of 20 ms")
    print(f"bytes: {SAMPLE_RATE * 2} per second as 16-bit mono PCM, {FRAME * 2} per frame, "
          f"{math.ceil(SAMPLE_RATE * 2 / 3) * 4} per second as base64")

    print("\nlevel every 100 ms (dBFS, loudest 20 ms frame in each):")
    strip: list[str] = []
    for f in range(0, frames, 5):
        loudest = max(frame_dbfs(samples, k * FRAME) for k in range(f, min(f + 5, frames)))
        strip.append("#" if loudest > -35 else "+" if loudest > -45 else ".")
    print("".join(strip))
    print(f"room noise {frame_dbfs(samples, 0):.1f} dBFS; speech {frame_dbfs(samples, 50 * FRAME):.1f} dBFS; "
          f"click {frame_dbfs(samples, 196 * FRAME):.1f} dBFS")

    for hangover_ms in (200, 600):
        for min_speech_ms in (0, 120):
            cfg = VadConfig(start_db=-35, stop_db=-40, hangover_ms=hangover_ms, min_speech_ms=min_speech_ms)
            segs = detect(samples, cfg)
            print(f"\nhang-over {hangover_ms} ms, minimum speech {min_speech_ms} ms -> {len(segs)} turn(s)")
            for s in segs:
                print(f"  speech {s['start_ms']}-{s['end_ms']} ms; end of turn decided at {s['decided_ms']} ms "
                      f"({s['decided_ms'] - s['end_ms']} ms after the last word)")
# endregion main


if __name__ == "__main__":
    main()
