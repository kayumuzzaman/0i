/**
 * Lab 26 Starter: Realtime Voice Pipeline
 */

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

  processIncomingAudio(_chunk: number[]): VadResult {
    // TODO Checkpoint 1: Compute RMS, buffer audio samples, and detect speech start
    return {
      isSpeech: false,
      rms: 0,
      bufferLength: 0,
    };
  }

  executeTurn(_mockTranscript?: string): TurnResult {
    // TODO Checkpoint 2: Transcribe buffer, stream response chunks, synthesize audio, calculate RTF
    return {
      transcription: "",
      responseChunks: [],
      responseText: "",
      synthesizedSamples: 0,
      audioDurationSec: 0,
      latencyMs: 0,
      synthesisMs: 0,
      rtf: 0,
    };
  }

  startAssistantStreaming(): void {
    // TODO Checkpoint 3: Mark assistant speaking
  }

  handleIncomingFrameWithInterruption(_frame: number[]): InterruptionResult {
    // TODO Checkpoint 3: Detect user speech barge-in during assistant playback and abort playback
    return {
      interrupted: false,
      cancelPlayback: false,
      rms: 0,
    };
  }
}
