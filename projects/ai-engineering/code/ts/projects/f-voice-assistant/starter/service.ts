/**
 * Project F Starter: voice assistant service.
 *
 * Skeletons for the typed STT/LLM/TTS seams, recorded-audio fixtures,
 * duplex realtime events, voice tools and signed ephemeral tokens.
 */

export interface AudioClip {
  id: string;
  sampleRateHz: number;
  samples: Float32Array;
}

export interface Transcript {
  clipId: string;
  text: string;
}

export interface AssistantReply {
  text: string;
}

export interface SynthesizedAudio {
  sampleRateHz: number;
  durationSeconds: number;
  samples: Float32Array;
}

export interface SttProvider {
  transcribe(clip: AudioClip): Promise<Transcript> | Transcript;
}

export interface LlmProvider {
  respond(transcript: Transcript): Promise<AssistantReply> | AssistantReply;
}

export interface TtsProvider {
  synthesize(
    reply: AssistantReply,
  ): Promise<SynthesizedAudio> | SynthesizedAudio;
}

export interface PipelineTurnResult {
  transcript: string;
  replyText: string;
  audioDurationSeconds: number;
  synthesizedSamples: number;
  mode: "recorded-fixture";
}

export type RealtimeEventType =
  | "user_speech_start"
  | "audio_chunk"
  | "interrupt"
  | "assistant_speech_start";

export interface RealtimeEvent {
  type: RealtimeEventType;
  data?: unknown;
}

export interface RealtimeEventResult {
  state: string;
  playbackActive: boolean;
}

export interface VoiceToolResult {
  result: string;
  spokenSummary: string;
}

export interface EphemeralTokenResult {
  token: string;
  expiresAt: number;
  kind: "signed_ephemeral";
}

export interface TokenValidationResult {
  valid: boolean;
  clientId?: string;
  scope?: string;
  error?: string;
}

export interface VoiceAssistantOptions {
  stt?: SttProvider;
  llm?: LlmProvider;
  tts?: TtsProvider;
  tools?: Record<string, (args: Record<string, unknown>) => VoiceToolResult>;
  /** Without one, make a random secret: a fixed default is a secret that everybody knows. */
  secret?: string;
}

export interface RecordedFixture {
  clip: AudioClip;
  transcript: string;
  reply: string;
  ttsDurationSeconds: number;
}

export interface FixtureProviders {
  stt: SttProvider;
  llm: LlmProvider;
  tts: TtsProvider;
  fixtures: readonly RecordedFixture[];
  sttCalls: number;
  llmCalls: number;
  ttsCalls: number;
}

export function fingerprint(_clip: AudioClip): string {
  throw new Error("not implemented");
}

export function createFixtureProviders(): FixtureProviders {
  // TODO: return recorded STT/LLM/TTS providers keyed by audio fingerprint and text.
  throw new Error("not implemented");
}

export class VoiceAssistantService {
  playbackActive = false;
  state = "idle";

  constructor(_opts: VoiceAssistantOptions = {}) {
    void _opts;
  }

  startPlayback(): void {
    // TODO: start assistant playback.
  }

  async processPipelineTurn(_clip: AudioClip): Promise<PipelineTurnResult> {
    // TODO: run audio through STT -> LLM -> TTS; fail closed without providers.
    throw new Error("not implemented");
  }

  handleRealtimeEvent(_event: RealtimeEvent): RealtimeEventResult {
    // TODO: barge-in and interrupt state machine. An audio_chunk never stops playback.
    throw new Error("not implemented");
  }

  executeVoiceTool(
    _toolName: string,
    _args: Record<string, unknown>,
  ): VoiceToolResult {
    // TODO: built-in and custom voice tools with spoken summaries.
    throw new Error("not implemented");
  }

  mintEphemeralToken(
    _clientId: string,
    _ttlSeconds = 60,
  ): EphemeralTokenResult {
    // TODO: sign short-lived claims with a server-held secret.
    throw new Error("not implemented");
  }

  validateEphemeralToken(
    _token: string,
    _nowSeconds?: number,
  ): TokenValidationResult {
    // TODO: verify signature and expiry before accepting claims. Accept each jti once.
    throw new Error("not implemented");
  }
}
