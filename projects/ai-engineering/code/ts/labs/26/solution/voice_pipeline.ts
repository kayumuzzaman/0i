/**
 * Lab 26 Solution: Realtime Voice Pipeline
 *
 * Implements an end-to-end realtime voice streaming architecture:
 * 1. Audio buffering and energy-based Voice Activity Detection (VAD).
 * 2. Cascaded turn execution (STT -> LLM response chunks -> TTS audio) with latency & RTF tracking.
 * 3. Full-duplex interruption / barge-in detection that aborts playback on user speech.
 */
import { liveProvider } from "../../../shared/live/index.ts";

/** What a live model is told for the LLM step (`LIVE=1` only). */
export const VOICE_SYSTEM =
  "You are a voice assistant. Answer in one or two short spoken sentences.";

export interface VoicePipelineConfig {
  vadThreshold?: number;
  sampleRate?: number;
  channels?: number;
}

export interface VadResult {
  isSpeech: boolean;
  rms: number;
  bufferLength: number;
}

export interface TurnResult {
  transcription: string;
  responseChunks: string[];
  responseText: string;
  synthesizedSamples: number;
  audioDurationSec: number;
  latencyMs: number;
  synthesisMs: number;
  rtf: number;
}

export interface InterruptionResult {
  interrupted: boolean;
  cancelPlayback: boolean;
  rms: number;
}

export class RealtimeVoicePipeline {
  readonly vadThreshold: number;
  readonly sampleRate: number;
  readonly channels: number;
  audioBuffer: number[] = [];
  isSpeechActive = false;
  isAssistantSpeaking = false;
  playbackCancelled = false;
  wasInterrupted = false;

  constructor(config: VoicePipelineConfig = {}) {
    this.vadThreshold = config.vadThreshold ?? 0.05;
    this.sampleRate = config.sampleRate ?? 24000;
    this.channels = config.channels ?? 1;
  }

  computeRms(samples: number[]): number {
    if (samples.length === 0) return 0;
    const sumSquares = samples.reduce((acc, val) => acc + val * val, 0);
    return Math.sqrt(sumSquares / samples.length);
  }

  processIncomingAudio(chunk: number[]): VadResult {
    const rms = this.computeRms(chunk);
    this.audioBuffer.push(...chunk);
    if (rms > this.vadThreshold) {
      this.isSpeechActive = true;
    }
    return {
      isSpeech: this.isSpeechActive,
      rms: Number(rms.toFixed(4)),
      bufferLength: this.audioBuffer.length,
    };
  }

  executeTurn(mockTranscript?: string): TurnResult {
    const transcription =
      mockTranscript ??
      (this.audioBuffer.length > 0 ? "What is my account balance?" : "Hello?");

    let responseChunks = ["Your current ", "balance is $4,250.00."];
    const live = liveProvider();
    if (live) {
      // LIVE=1: the LLM step of the cascade is a local model (shared/live).
      // The STT and TTS steps stay the lab's stand-ins.
      responseChunks = [
        live.chatSync([
          { role: "system", content: VOICE_SYSTEM },
          { role: "user", content: transcription },
        ]).text,
      ];
    }
    const responseText = responseChunks.join("");
    const synthesizedSamples = 32000;
    const audioDurationSec = 1.33;
    const latencyMs = 240; // the wait before the first audio
    const synthesisMs = 133; // the time to synthesise all of the audio
    const rtf = Number((synthesisMs / 1000 / audioDurationSec).toFixed(2));

    this.audioBuffer = [];
    this.isSpeechActive = false;

    return {
      transcription,
      responseChunks,
      responseText,
      synthesizedSamples,
      audioDurationSec,
      latencyMs,
      synthesisMs,
      rtf,
    };
  }

  startAssistantStreaming(): void {
    this.isAssistantSpeaking = true;
    this.playbackCancelled = false;
    this.wasInterrupted = false;
  }

  handleIncomingFrameWithInterruption(frame: number[]): InterruptionResult {
    const rms = this.computeRms(frame);
    const isSpeech = rms > this.vadThreshold;

    if (this.isAssistantSpeaking && isSpeech) {
      this.isAssistantSpeaking = false;
      this.playbackCancelled = true;
      this.wasInterrupted = true;
      this.isSpeechActive = true;
      this.audioBuffer.push(...frame);
      return {
        interrupted: true,
        cancelPlayback: true,
        rms: Number(rms.toFixed(4)),
      };
    }

    return {
      interrupted: false,
      cancelPlayback: false,
      rms: Number(rms.toFixed(4)),
    };
  }
}
