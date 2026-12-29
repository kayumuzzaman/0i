"""Lab 26 Solution: Realtime Voice Pipeline.

Implements an end-to-end realtime voice streaming architecture:
1. Audio buffering and energy-based Voice Activity Detection (VAD).
2. Cascaded turn execution (STT -> LLM response chunks -> TTS audio) with latency & RTF tracking.
3. Full-duplex interruption / barge-in detection that aborts playback on user speech.
"""

from __future__ import annotations

import math
from typing import TypedDict

from shared.live import chat_text, live_provider

#: What a live model is told for the LLM step (``LIVE=1`` only).
VOICE_SYSTEM = "You are a voice assistant. Answer in one or two short spoken sentences."


class VadResult(TypedDict):
    isSpeech: bool
    rms: float
    bufferLength: int


class TurnResult(TypedDict):
    transcription: str
    responseChunks: list[str]
    responseText: str
    synthesizedSamples: int
    audioDurationSec: float
    latencyMs: int
    synthesisMs: int
    rtf: float


class InterruptionResult(TypedDict):
    interrupted: bool
    cancelPlayback: bool
    rms: float


class RealtimeVoicePipeline:
    def __init__(
        self,
        vadThreshold: float = 0.05,
        sampleRate: int = 24000,
        channels: int = 1,
    ) -> None:
        self.vadThreshold = vadThreshold
        self.sampleRate = sampleRate
        self.channels = channels
        self.audioBuffer: list[float] = []
        self.isSpeechActive = False
        self.isAssistantSpeaking = False
        self.playbackCancelled = False
        self.wasInterrupted = False

    def compute_rms(self, samples: list[float]) -> float:
        if not samples:
            return 0.0
        sum_sq = sum(x * x for x in samples)
        return math.sqrt(sum_sq / len(samples))

    def processIncomingAudio(self, chunk: list[float]) -> VadResult:
        rms = self.compute_rms(chunk)
        self.audioBuffer.extend(chunk)
        if rms > self.vadThreshold:
            self.isSpeechActive = True
        return {
            "isSpeech": self.isSpeechActive,
            "rms": round(rms, 4),
            "bufferLength": len(self.audioBuffer),
        }

    def executeTurn(self, mock_transcript: str | None = None) -> TurnResult:
        transcription = (
            mock_transcript
            if mock_transcript is not None
            else ("What is my account balance?" if self.audioBuffer else "Hello?")
        )

        response_chunks = ["Your current ", "balance is $4,250.00."]
        live = live_provider()
        if live is not None:
            # LIVE=1: the LLM step of the cascade is a local model (shared.live).
            # The STT and TTS steps stay the lab's stand-ins.
            response_chunks = [chat_text(live, transcription, VOICE_SYSTEM)]
        response_text = "".join(response_chunks)
        synthesized_samples = 32000
        audio_duration_sec = 1.33
        latency_ms = 240  # the wait before the first audio
        synthesis_ms = 133  # the time to synthesise all of the audio
        rtf = round((synthesis_ms / 1000) / audio_duration_sec, 2)

        self.audioBuffer.clear()
        self.isSpeechActive = False

        return {
            "transcription": transcription,
            "responseChunks": response_chunks,
            "responseText": response_text,
            "synthesizedSamples": synthesized_samples,
            "audioDurationSec": audio_duration_sec,
            "latencyMs": latency_ms,
            "synthesisMs": synthesis_ms,
            "rtf": rtf,
        }

    def startAssistantStreaming(self) -> None:
        self.isAssistantSpeaking = True
        self.playbackCancelled = False
        self.wasInterrupted = False

    def handleIncomingFrameWithInterruption(
        self, frame: list[float]
    ) -> InterruptionResult:
        rms = self.compute_rms(frame)
        is_speech = rms > self.vadThreshold

        if self.isAssistantSpeaking and is_speech:
            self.isAssistantSpeaking = False
            self.playbackCancelled = True
            self.wasInterrupted = True
            self.isSpeechActive = True
            self.audioBuffer.extend(frame)
            return {
                "interrupted": True,
                "cancelPlayback": True,
                "rms": round(rms, 4),
            }

        return {
            "interrupted": False,
            "cancelPlayback": False,
            "rms": round(rms, 4),
        }
