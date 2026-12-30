"""Lab 26 Starter: Realtime Voice Pipeline."""

from __future__ import annotations

from typing import TypedDict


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

    def processIncomingAudio(self, chunk: list[float]) -> VadResult:
        # TODO Checkpoint 1: Compute RMS, buffer audio samples, and detect speech start
        return {
            "isSpeech": False,
            "rms": 0.0,
            "bufferLength": 0,
        }

    def executeTurn(self, mock_transcript: str | None = None) -> TurnResult:
        # TODO Checkpoint 2: Transcribe buffer, stream response chunks, synthesize audio, calculate RTF
        return {
            "transcription": "",
            "responseChunks": [],
            "responseText": "",
            "synthesizedSamples": 0,
            "audioDurationSec": 0.0,
            "latencyMs": 0,
            "synthesisMs": 0,
            "rtf": 0.0,
        }

    def startAssistantStreaming(self) -> None:
        # TODO Checkpoint 3: Mark assistant speaking
        pass

    def handleIncomingFrameWithInterruption(
        self, frame: list[float]
    ) -> InterruptionResult:
        # TODO Checkpoint 3: Detect user speech barge-in during assistant playback and abort playback
        return {
            "interrupted": False,
            "cancelPlayback": False,
            "rms": 0.0,
        }
