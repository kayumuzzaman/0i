"""Project F Starter: voice assistant service.

Skeletons for the typed STT/LLM/TTS seams, recorded-audio fixtures, duplex
realtime events, voice tools and signed ephemeral tokens.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass
class AudioClip:
    id: str
    sample_rate_hz: int
    samples: list[float]


@dataclass
class Transcript:
    clip_id: str
    text: str


@dataclass
class AssistantReply:
    text: str


@dataclass
class SynthesizedAudio:
    sample_rate_hz: int
    duration_seconds: float
    samples: list[float]


class SttProvider(Protocol):
    def transcribe(self, clip: AudioClip) -> Any: ...


class LlmProvider(Protocol):
    def respond(self, transcript: Transcript) -> Any: ...


class TtsProvider(Protocol):
    def synthesize(self, reply: AssistantReply) -> Any: ...


@dataclass
class PipelineTurnResult:
    transcript: str
    reply_text: str
    audio_duration_seconds: float
    synthesized_samples: int
    mode: str = "recorded-fixture"


@dataclass
class RealtimeEventResult:
    state: str
    playback_active: bool


@dataclass
class VoiceToolResult:
    result: str
    spoken_summary: str


@dataclass
class EphemeralTokenResult:
    token: str
    expires_at: int
    kind: str = "signed_ephemeral"


@dataclass
class TokenValidationResult:
    valid: bool
    client_id: str | None = None
    scope: str | None = None
    error: str | None = None


@dataclass
class RecordedFixture:
    clip: AudioClip
    transcript: str
    reply: str
    tts_duration_seconds: float


@dataclass
class FixtureProviders:
    stt: SttProvider
    llm: LlmProvider
    tts: TtsProvider
    fixtures: tuple[RecordedFixture, ...]


def fingerprint(clip: AudioClip) -> str:
    raise NotImplementedError


def create_fixture_providers() -> FixtureProviders:
    # TODO: return recorded STT/LLM/TTS providers keyed by audio fingerprint and text.
    raise NotImplementedError


createFixtureProviders = create_fixture_providers


class VoiceAssistantService:
    def __init__(
        self,
        stt: SttProvider | None = None,
        llm: LlmProvider | None = None,
        tts: TtsProvider | None = None,
        tools: dict[str, Any] | None = None,
        secret: str | None = None,
        **_kwargs: Any,
    ) -> None:
        # TODO: keep the secret. Without one, make a random secret: a fixed default is a
        # secret that everybody knows.
        self.playback_active = False
        self.state = "idle"

    def start_playback(self) -> None:
        raise NotImplementedError

    startPlayback = start_playback

    async def process_pipeline_turn(self, clip: AudioClip) -> PipelineTurnResult:
        # TODO: run audio through STT -> LLM -> TTS; fail closed without providers.
        raise NotImplementedError

    processPipelineTurn = process_pipeline_turn

    def handle_realtime_event(self, event: dict[str, Any]) -> RealtimeEventResult:
        # TODO: barge-in and interrupt state machine. An audio_chunk never stops playback.
        raise NotImplementedError

    handleRealtimeEvent = handle_realtime_event

    def execute_voice_tool(self, tool_name: str, args: dict[str, Any]) -> VoiceToolResult:
        raise NotImplementedError

    executeVoiceTool = execute_voice_tool

    def mint_ephemeral_token(
        self, client_id: str, ttl_seconds: int = 60
    ) -> EphemeralTokenResult:
        raise NotImplementedError

    mintEphemeralToken = mint_ephemeral_token

    def validate_ephemeral_token(
        self, token: str, now_seconds: float | None = None
    ) -> TokenValidationResult:
        # TODO: verify signature and expiry before accepting claims. Accept each jti once.
        raise NotImplementedError

    validateEphemeralToken = validate_ephemeral_token
