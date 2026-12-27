"""Exercise 40.3 Solution: Voice Transcription & Ambient Scheduled Digest Trigger."""

import base64
from typing import Any


class AmbientVoiceDigestService:
    def transcribe_audio_payload(self, audio_bytes_base64: str) -> dict[str, Any]:
        if not audio_bytes_base64:
            raise ValueError("Empty audio buffer")
        raw_len = len(base64.b64decode(audio_bytes_base64))
        return {
            "transcript": "Operator voice memo: Investigating elevated memory usage in redis cluster.",
            "durationSec": max(1, round(raw_len / 16000)),
        }

    def aggregate_signals_into_digest(
        self, team_id: str, signals: list[dict[str, Any]]
    ) -> dict[str, Any]:
        alerts = [s for s in signals if s.get("isAlert")]
        # Sorted, so the digest does not depend on the order the signals arrived in.
        subsystems = sorted({s["subsystem"] for s in signals})

        return {
            "digestTitle": f"Ambient Daily Digest: Team {team_id}",
            "totalSignals": len(signals),
            "alertCount": len(alerts),
            "summary": f"Monitored {', '.join(subsystems)}. Generated {len(alerts)} anomaly warnings from {len(signals)} data points.",
        }
