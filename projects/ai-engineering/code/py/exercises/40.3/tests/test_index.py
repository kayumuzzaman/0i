"""Tests for Exercise 40.3: Voice Transcription & Ambient Digest."""

import base64

from bookrun.target import load

ex = load("index")


def test_transcribes_audio_payloads_and_estimates_duration() -> None:
    svc = ex.AmbientVoiceDigestService()
    fake_base64 = base64.b64encode(b"audio-bytes-16000-hz-sample-data").decode("utf-8")
    voice = svc.transcribe_audio_payload(fake_base64)
    assert "Operator voice memo" in voice["transcript"]
    assert voice["durationSec"] > 0


def test_aggregates_signals_into_structured_digest() -> None:
    svc = ex.AmbientVoiceDigestService()
    signals = [
        {"timestamp": 1, "subsystem": "redis", "metric": "mem_used", "value": 85, "isAlert": True},
        {"timestamp": 2, "subsystem": "redis", "metric": "evictions", "value": 12, "isAlert": True},
        {"timestamp": 3, "subsystem": "postgres", "metric": "active_conn", "value": 30, "isAlert": False},
    ]

    digest = svc.aggregate_signals_into_digest("data-platform", signals)
    assert digest["totalSignals"] == 3
    assert digest["alertCount"] == 2
    assert "postgres, redis" in digest["summary"]
    assert "2 anomaly warnings" in digest["summary"]
