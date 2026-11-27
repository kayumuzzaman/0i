"""Exercise 40.3 Starter: Voice Transcription & Ambient Scheduled Digest Trigger."""

from typing import Any


class AmbientVoiceDigestService:
    def transcribe_audio_payload(self, audio_bytes_base64: str) -> dict[str, Any]:
        # TODO: Transcribe audio
        return {"transcript": "", "durationSec": 0}

    def aggregate_signals_into_digest(
        self, team_id: str, signals: list[dict[str, Any]]
    ) -> dict[str, Any]:
        # TODO: Aggregate signals into digest
        return {"digestTitle": "", "totalSignals": 0, "alertCount": 0, "summary": ""}
