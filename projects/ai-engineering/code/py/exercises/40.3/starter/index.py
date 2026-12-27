"""Exercise 40.3 Starter: Voice Transcription & Ambient Scheduled Digest Trigger."""

from typing import Any


class AmbientVoiceDigestService:
    def transcribe_audio_payload(self, audio_bytes_base64: str) -> dict[str, Any]:
        # TODO: A stand-in for a speech model. Raise on an empty payload. Otherwise
        # return the transcript "Operator voice memo: Investigating elevated memory
        # usage in redis cluster." and a duration of one second per 16,000 decoded
        # bytes, rounded, and at least 1.
        return {"transcript": "", "durationSec": 0}

    def aggregate_signals_into_digest(
        self, team_id: str, signals: list[dict[str, Any]]
    ) -> dict[str, Any]:
        # TODO: Title "Ambient Daily Digest: Team <id>". Count the signals and the
        # alerts. Summary: "Monitored <subsystems>. Generated <alerts> anomaly
        # warnings from <signals> data points.", with each subsystem named once,
        # sorted and joined by ", ".
        return {"digestTitle": "", "totalSignals": 0, "alertCount": 0, "summary": ""}
