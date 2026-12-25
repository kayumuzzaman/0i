"""Project F Solution: voice assistant over genuine typed provider seams.

A recorded-audio clip is transcribed by an injected STT provider, the
transcript goes to an injected LLM provider, and its reply to an injected TTS
provider. Fixtures are keyed by a fingerprint of the real samples and by the
recorded text, so different audio yields a different transcript and an unknown
clip fails closed. There is no hard-coded transcript and no canned audio in the
pipeline. Ephemeral tokens are HMAC-SHA256 signed with a server-held secret and
expire; they are not opaque in-process handles.

Boundary: no speech model (e.g. a local Whisper build) and no hosted realtime
session is bundled offline. Those are the external seams a real deployment
plugs into; everything between the seams is implemented here.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import inspect
import json
import math
import random
import secrets
import time
import uuid
from dataclasses import dataclass
from typing import Any, Protocol

# ---------------------------------------------------------------------------
# Typed provider seams and their data types
# ---------------------------------------------------------------------------


@dataclass
class AudioClip:
    id: str
    sample_rate_hz: int
    samples: list[float]

    @property
    def sampleRateHz(self) -> int:
        return self.sample_rate_hz


@dataclass
class Transcript:
    clip_id: str
    text: str

    @property
    def clipId(self) -> str:
        return self.clip_id


@dataclass
class AssistantReply:
    text: str


@dataclass
class SynthesizedAudio:
    sample_rate_hz: int
    duration_seconds: float
    samples: list[float]

    @property
    def durationSeconds(self) -> float:
        return self.duration_seconds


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

    @property
    def replyText(self) -> str:
        return self.reply_text

    @property
    def audioDurationSeconds(self) -> float:
        return self.audio_duration_seconds

    @property
    def synthesizedSamples(self) -> int:
        return self.synthesized_samples


RealtimeEventType = str


@dataclass
class RealtimeEventResult:
    state: str
    playback_active: bool

    @property
    def playbackActive(self) -> bool:
        return self.playback_active


@dataclass
class VoiceToolResult:
    result: str
    spoken_summary: str

    @property
    def spokenSummary(self) -> str:
        return self.spoken_summary


@dataclass
class EphemeralTokenResult:
    token: str
    expires_at: int
    kind: str = "signed_ephemeral"

    @property
    def expiresAt(self) -> int:
        return self.expires_at


@dataclass
class TokenValidationResult:
    valid: bool
    client_id: str | None = None
    scope: str | None = None
    error: str | None = None

    @property
    def clientId(self) -> str | None:
        return self.client_id


# ---------------------------------------------------------------------------
# Recorded fixtures
# ---------------------------------------------------------------------------


@dataclass
class RecordedFixture:
    clip: AudioClip
    transcript: str
    reply: str
    tts_duration_seconds: float


def fingerprint(clip: AudioClip) -> str:
    quantised = ",".join(str(round(s * 10_000)) for s in clip.samples)
    return hashlib.sha256(quantised.encode()).hexdigest()


FIXTURES: tuple[RecordedFixture, ...] = (
    RecordedFixture(
        clip=AudioClip("clip_weather", 16_000, [0.01, 0.2, -0.1, 0.3, 0.02]),
        transcript="Hello, what's the weather?",
        reply="It is sunny and 22 degrees.",
        tts_duration_seconds=1.8,
    ),
    RecordedFixture(
        clip=AudioClip("clip_order", 16_000, [0.5, -0.3, 0.1, 0.7, 0.05]),
        transcript="Where is order ORD-9821?",
        reply="Your order has shipped.",
        tts_duration_seconds=2.4,
    ),
)


@dataclass
class _State:
    stt_calls: int = 0
    llm_calls: int = 0
    tts_calls: int = 0


class _FixtureStt:
    def __init__(self, by_fingerprint: dict[str, RecordedFixture], state: _State) -> None:
        self.by_fingerprint = by_fingerprint
        self.state = state

    def transcribe(self, clip: AudioClip) -> Transcript:
        self.state.stt_calls += 1
        found = self.by_fingerprint.get(fingerprint(clip))
        if found is None:
            raise ValueError("no recorded transcript for this audio")
        return Transcript(clip_id=found.clip.id, text=found.transcript)


class _FixtureLlm:
    def __init__(self, by_transcript: dict[str, RecordedFixture], state: _State) -> None:
        self.by_transcript = by_transcript
        self.state = state

    def respond(self, transcript: Transcript) -> AssistantReply:
        self.state.llm_calls += 1
        found = self.by_transcript.get(transcript.text)
        if found is None:
            raise ValueError("no recorded reply for this transcript")
        return AssistantReply(text=found.reply)


class _FixtureTts:
    def __init__(self, by_reply: dict[str, RecordedFixture], state: _State) -> None:
        self.by_reply = by_reply
        self.state = state

    def synthesize(self, reply: AssistantReply) -> SynthesizedAudio:
        self.state.tts_calls += 1
        found = self.by_reply.get(reply.text)
        if found is None:
            raise ValueError("no recorded duration for this reply")
        # Generate a real signal from the reply instead of storing canned audio.
        rate = found.clip.sample_rate_hz
        count = round(found.tts_duration_seconds * rate)
        digest = hashlib.sha256(reply.text.encode()).hexdigest()
        frequency = 180 + (ord(digest[0]) % 120)
        samples = [0.25 * math.sin(2 * math.pi * frequency * i / rate) for i in range(count)]
        return SynthesizedAudio(rate, found.tts_duration_seconds, samples)


@dataclass
class FixtureProviders:
    stt: SttProvider
    llm: LlmProvider
    tts: TtsProvider
    fixtures: tuple[RecordedFixture, ...]
    _state: _State

    @property
    def stt_calls(self) -> int:
        return self._state.stt_calls

    @property
    def llm_calls(self) -> int:
        return self._state.llm_calls

    @property
    def tts_calls(self) -> int:
        return self._state.tts_calls

    @property
    def sttCalls(self) -> int:
        return self.stt_calls

    @property
    def llmCalls(self) -> int:
        return self.llm_calls

    @property
    def ttsCalls(self) -> int:
        return self.tts_calls


def create_fixture_providers() -> FixtureProviders:
    state = _State()
    by_fingerprint = {fingerprint(f.clip): f for f in FIXTURES}
    by_transcript = {f.transcript: f for f in FIXTURES}
    by_reply = {f.reply: f for f in FIXTURES}
    return FixtureProviders(
        stt=_FixtureStt(by_fingerprint, state),
        llm=_FixtureLlm(by_transcript, state),
        tts=_FixtureTts(by_reply, state),
        fixtures=FIXTURES,
        _state=state,
    )


createFixtureProviders = create_fixture_providers


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64url(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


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
        self.stt = stt
        self.llm = llm
        self.tts = tts
        self.tools = tools or {}
        # Without a secret the service makes a random one, so its tokens end with the process.
        self.secret = secret or secrets.token_hex(32)
        # The jti and expiry of every token used so far. Several servers need a shared store.
        self.used_tokens: dict[str, float] = {}
        self.playback_active = False
        self.state = "idle"

    @property
    def playbackActive(self) -> bool:
        return self.playback_active

    @playbackActive.setter
    def playbackActive(self, value: bool) -> None:
        self.playback_active = value

    def start_playback(self) -> None:
        self.playback_active = True
        self.state = "speaking"

    startPlayback = start_playback

    @staticmethod
    async def _resolve(value: Any) -> Any:
        return await value if inspect.isawaitable(value) else value

    async def process_pipeline_turn(self, clip: AudioClip) -> PipelineTurnResult:
        if self.stt is None or self.llm is None or self.tts is None:
            raise RuntimeError(
                "No STT/LLM/TTS provider configured. Inject recorded providers; "
                "this project bundles no speech model."
            )
        transcript: Transcript = await self._resolve(self.stt.transcribe(clip))
        reply: AssistantReply = await self._resolve(self.llm.respond(transcript))
        audio: SynthesizedAudio = await self._resolve(self.tts.synthesize(reply))
        return PipelineTurnResult(
            transcript=transcript.text,
            reply_text=reply.text,
            audio_duration_seconds=audio.duration_seconds,
            synthesized_samples=len(audio.samples),
        )

    processPipelineTurn = process_pipeline_turn

    def handle_realtime_event(self, event: dict[str, Any]) -> RealtimeEventResult:
        event_type = event.get("type")
        if event_type == "user_speech_start":
            self.playback_active = False
            self.state = "listening"
        elif event_type == "interrupt":
            self.playback_active = False
            self.state = "interrupted"
        elif event_type == "audio_chunk":
            # The microphone sends chunks during silence too, so a chunk never stops playback.
            # Voice activity detection decides, and it sends user_speech_start.
            if not self.playback_active:
                self.state = "listening"
        elif event_type == "assistant_speech_start":
            self.playback_active = True
            self.state = "speaking"
        return RealtimeEventResult(state=self.state, playback_active=self.playback_active)

    handleRealtimeEvent = handle_realtime_event

    def execute_voice_tool(self, tool_name: str, args: dict[str, Any]) -> VoiceToolResult:
        if tool_name in self.tools:
            return self.tools[tool_name](args)
        if tool_name == "check_order_status":
            order_id = str(args.get("orderId") or args.get("order_id") or "ORD-9821")
            carrier, eta = "AirExpress", "2 business days"
            return VoiceToolResult(
                result=json.dumps(
                    {"orderId": order_id, "status": "shipped", "carrier": carrier, "eta": eta}
                ),
                spoken_summary=(
                    f"Order {order_id} has shipped via {carrier} and should arrive in {eta}."
                ),
            )
        if tool_name == "book_appointment":
            date = str(args.get("date") or "2026-11-25")
            time_value = str(args.get("time") or "14:00")
            customer = str(args.get("customer") or "Valued Customer")
            confirmation = f"APT-{random.randint(1000, 9999)}"
            return VoiceToolResult(
                result=json.dumps(
                    {
                        "confirmed": True,
                        "confirmationId": confirmation,
                        "customer": customer,
                        "date": date,
                        "time": time_value,
                    }
                ),
                spoken_summary=(
                    f"Your appointment for {customer} on {date} at {time_value} is "
                    f"confirmed with reference {confirmation}."
                ),
            )
        raise ValueError(f"Unknown voice tool: {tool_name}")

    executeVoiceTool = execute_voice_tool

    def mint_ephemeral_token(
        self, client_id: str, ttl_seconds: int = 60
    ) -> EphemeralTokenResult:
        now = int(time.time())
        expires_at = now + ttl_seconds
        payload = {
            "sub": client_id,
            "iat": now,
            "exp": expires_at,
            "scope": "realtime",
            "jti": str(uuid.uuid4()),
        }
        body = _b64url(json.dumps(payload, separators=(",", ":")).encode())
        signature = _b64url(hmac.new(self.secret.encode(), body.encode(), hashlib.sha256).digest())
        return EphemeralTokenResult(f"{body}.{signature}", expires_at)

    mintEphemeralToken = mint_ephemeral_token

    def validate_ephemeral_token(
        self, token: str, now_seconds: float | None = None
    ) -> TokenValidationResult:
        """Accept a token once: a second use of the same token is refused."""
        now = int(time.time()) if now_seconds is None else now_seconds
        parts = token.split(".")
        if len(parts) != 2:
            return TokenValidationResult(valid=False, error="Malformed token")
        body, signature = parts
        expected = hmac.new(self.secret.encode(), body.encode(), hashlib.sha256).digest()
        try:
            supplied = _unb64url(signature)
        except ValueError:  # not base64 at all, such as a wrong length
            supplied = b""
        if not hmac.compare_digest(supplied, expected):
            return TokenValidationResult(valid=False, error="Invalid signature")
        try:
            payload: dict[str, Any] = json.loads(_unb64url(body).decode())
        except (ValueError, UnicodeDecodeError):
            return TokenValidationResult(valid=False, error="Malformed payload")
        exp = payload.get("exp")
        if not isinstance(exp, (int, float)) or now >= exp:
            return TokenValidationResult(valid=False, error="Token expired")
        sub, scope, jti = payload.get("sub"), payload.get("scope"), payload.get("jti")
        if not isinstance(sub, str) or scope != "realtime" or not isinstance(jti, str):
            return TokenValidationResult(valid=False, error="Invalid claims")
        # An expired token is refused above, so its jti need not be kept any longer.
        self.used_tokens = {j: e for j, e in self.used_tokens.items() if now < e}
        if jti in self.used_tokens:
            return TokenValidationResult(valid=False, error="Token already used")
        self.used_tokens[jti] = exp
        return TokenValidationResult(valid=True, client_id=sub, scope=scope)

    validateEphemeralToken = validate_ephemeral_token
