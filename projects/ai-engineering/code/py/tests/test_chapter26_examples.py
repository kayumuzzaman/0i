"""Tests for Chapter 26 examples (Voice and Realtime Agents)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "26"
TS_DIR = Path(__file__).resolve().parents[2] / "ts" / "examples" / "26"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(f"ex26_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look their module up here
    spec.loader.exec_module(module)
    return module


_speaking = _load("speaking")
_vad = _load("vad")
align, chunk_for_speech, truncate_at = _speaking.align, _speaking.chunk_for_speech, _speaking.truncate_at
VadConfig, detect, synthesise = _vad.VadConfig, _vad.detect, _vad.synthesise


@pytest.mark.parametrize("name", ["vad", "speaking"])
def test_example_matches_recording_and_ts(name: str) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run([sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
                            capture_output=True, text=True, check=True)
    assert result.stdout == recorded
    assert recorded == (TS_DIR / f"{name}.txt").read_text(encoding="utf-8")


def test_hangover_trades_split_turns_for_delay() -> None:
    samples = synthesise()
    assert len(detect(samples, VadConfig(-35, -40, 200, 120))) == 2
    assert len(detect(samples, VadConfig(-35, -40, 600, 120))) == 1


def test_barge_in_keeps_only_played_words() -> None:
    words = align("One two three.")
    assert truncate_at(words, words[1].end_ms)["heard_text"] == "One two"
    assert chunk_for_speech(["Hi there. More", " words follow"]) == ["Hi there.", "More words follow"]


def test_speech_still_open_when_the_audio_ends_is_a_segment_too() -> None:
    cfg = VadConfig(start_db=-35, stop_db=-40, hangover_ms=600, min_speech_ms=120)
    samples = synthesise()
    cut = samples[: _vad.SAMPLE_RATE]  # one second: speech began at 0.6 s
    assert detect(cut, cfg) == [{"start_ms": 600, "end_ms": 1000, "decided_ms": 1000}]
    assert detect(samples[: _vad.SAMPLE_RATE * 7 // 10], cfg) == []  # 100 ms is too short
