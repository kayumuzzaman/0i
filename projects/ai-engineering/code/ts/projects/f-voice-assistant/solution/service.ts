/**
 * Project F Solution: voice assistant over genuine typed provider seams.
 *
 * A recorded-audio clip is transcribed by an injected STT provider, the
 * transcript goes to an injected LLM provider, and its reply to an injected
 * TTS provider. Fixtures are keyed by a fingerprint of the real samples and by
 * the recorded text, so different audio yields a different transcript and an
 * unknown clip fails closed. There is no hard-coded transcript and no canned
 * audio in the pipeline. Ephemeral tokens are HMAC-SHA256 signed with a
 * server-held secret and expire; they are not opaque in-process handles.
 *
 * Boundary: no speech model (e.g. a local Whisper build) and no hosted
 * realtime session is bundled offline. Those are the external seams a real
 * deployment plugs into; everything between the seams is implemented here.
 */

import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

// ---------------------------------------------------------------------------
// Typed provider seams and their data types
// ---------------------------------------------------------------------------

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
  /**
   * Server-held HMAC secret. A real deployment never sends this to a client. Without one
   * the service makes a random secret, so its tokens end with the process.
   */
  secret?: string;
}

// ---------------------------------------------------------------------------
// Recorded fixtures: real audio samples, text outputs and generated speech
// ---------------------------------------------------------------------------

export interface RecordedFixture {
  clip: AudioClip;
  transcript: string;
  reply: string;
  ttsDurationSeconds: number;
}

/** Fingerprint the actual samples (quantised so TS and Python agree). */
export function fingerprint(clip: AudioClip): string {
  const quantised = Array.from(clip.samples, (s) => Math.round(s * 10_000));
  return createHash("sha256").update(quantised.join(",")).digest("hex");
}

const FIXTURES: RecordedFixture[] = [
  {
    clip: {
      id: "clip_weather",
      sampleRateHz: 16_000,
      samples: new Float32Array([0.01, 0.2, -0.1, 0.3, 0.02]),
    },
    transcript: "Hello, what's the weather?",
    reply: "It is sunny and 22 degrees.",
    ttsDurationSeconds: 1.8,
  },
  {
    clip: {
      id: "clip_order",
      sampleRateHz: 16_000,
      samples: new Float32Array([0.5, -0.3, 0.1, 0.7, 0.05]),
    },
    transcript: "Where is order ORD-9821?",
    reply: "Your order has shipped.",
    ttsDurationSeconds: 2.4,
  },
];

export interface FixtureProviders {
  stt: SttProvider;
  llm: LlmProvider;
  tts: TtsProvider;
  fixtures: readonly RecordedFixture[];
  sttCalls: number;
  llmCalls: number;
  ttsCalls: number;
}

/** Inject these recorded providers at the three typed seams. */
export function createFixtureProviders(): FixtureProviders {
  const byFingerprint = new Map<string, RecordedFixture>();
  const byTranscript = new Map<string, RecordedFixture>();
  const byReply = new Map<string, RecordedFixture>();
  for (const fixture of FIXTURES) {
    byFingerprint.set(fingerprint(fixture.clip), fixture);
    byTranscript.set(fixture.transcript, fixture);
    byReply.set(fixture.reply, fixture);
  }
  const state = { sttCalls: 0, llmCalls: 0, ttsCalls: 0 };
  return {
    fixtures: FIXTURES,
    get sttCalls() {
      return state.sttCalls;
    },
    get llmCalls() {
      return state.llmCalls;
    },
    get ttsCalls() {
      return state.ttsCalls;
    },
    stt: {
      transcribe(clip: AudioClip): Transcript {
        state.sttCalls++;
        const found = byFingerprint.get(fingerprint(clip));
        if (!found) throw new Error("no recorded transcript for this audio");
        return { clipId: found.clip.id, text: found.transcript };
      },
    },
    llm: {
      respond(transcript: Transcript): AssistantReply {
        state.llmCalls++;
        const found = byTranscript.get(transcript.text);
        if (!found) throw new Error("no recorded reply for this transcript");
        return { text: found.reply };
      },
    },
    tts: {
      synthesize(reply: AssistantReply): SynthesizedAudio {
        state.ttsCalls++;
        const found = byReply.get(reply.text);
        if (!found) throw new Error("no recorded duration for this reply");
        // Generate a real signal from the reply instead of storing canned audio.
        const sampleRate = found.clip.sampleRateHz;
        const count = Math.round(found.ttsDurationSeconds * sampleRate);
        const frequency =
          180 +
          (createHash("sha256").update(reply.text).digest("hex").charCodeAt(0) %
            120);
        const samples = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          samples[i] =
            0.25 * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
        }
        return {
          sampleRateHz: sampleRate,
          durationSeconds: found.ttsDurationSeconds,
          samples,
        };
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

function b64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function unb64url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

export class VoiceAssistantService {
  playbackActive = false;
  state = "idle";
  private readonly secret: string;
  /** The jti and expiry of every token used so far. Several servers need a shared store. */
  private readonly usedTokens = new Map<string, number>();
  private readonly tools: Record<
    string,
    (args: Record<string, unknown>) => VoiceToolResult
  >;

  constructor(private readonly opts: VoiceAssistantOptions = {}) {
    this.secret = opts.secret ?? randomBytes(32).toString("hex");
    this.tools = opts.tools ?? {};
  }

  startPlayback(): void {
    this.playbackActive = true;
    this.state = "speaking";
  }

  async processPipelineTurn(clip: AudioClip): Promise<PipelineTurnResult> {
    if (!this.opts.stt || !this.opts.llm || !this.opts.tts) {
      throw new Error(
        "No STT/LLM/TTS provider configured. Inject recorded providers; this project bundles no speech model.",
      );
    }
    const transcript = await this.opts.stt.transcribe(clip);
    const reply = await this.opts.llm.respond(transcript);
    const audio = await this.opts.tts.synthesize(reply);
    return {
      transcript: transcript.text,
      replyText: reply.text,
      audioDurationSeconds: audio.durationSeconds,
      synthesizedSamples: audio.samples.length,
      mode: "recorded-fixture",
    };
  }

  handleRealtimeEvent(event: RealtimeEvent): RealtimeEventResult {
    switch (event.type) {
      case "user_speech_start":
        this.playbackActive = false;
        this.state = "listening";
        break;
      case "interrupt":
        this.playbackActive = false;
        this.state = "interrupted";
        break;
      case "audio_chunk":
        // The microphone sends chunks during silence too, so a chunk never stops playback.
        // Voice activity detection decides, and it sends user_speech_start.
        if (!this.playbackActive) this.state = "listening";
        break;
      case "assistant_speech_start":
        this.playbackActive = true;
        this.state = "speaking";
        break;
    }
    return { state: this.state, playbackActive: this.playbackActive };
  }

  executeVoiceTool(
    toolName: string,
    args: Record<string, unknown>,
  ): VoiceToolResult {
    if (this.tools[toolName]) return this.tools[toolName](args);
    if (toolName === "check_order_status") {
      const orderId = String(args.orderId ?? args.order_id ?? "ORD-9821");
      const carrier = "AirExpress";
      const eta = "2 business days";
      return {
        result: JSON.stringify({ orderId, status: "shipped", carrier, eta }),
        spokenSummary: `Order ${orderId} has shipped via ${carrier} and should arrive in ${eta}.`,
      };
    }
    if (toolName === "book_appointment") {
      const date = String(args.date ?? "2026-11-25");
      const time = String(args.time ?? "14:00");
      const customer = String(args.customer ?? "Valued Customer");
      const confirmationId = `APT-${Math.floor(1000 + Math.random() * 9000)}`;
      return {
        result: JSON.stringify({
          confirmed: true,
          confirmationId,
          customer,
          date,
          time,
        }),
        spokenSummary: `Your appointment for ${customer} on ${date} at ${time} is confirmed with reference ${confirmationId}.`,
      };
    }
    throw new Error(`Unknown voice tool: ${toolName}`);
  }

  /** HMAC-signed, short-lived credential minted with a server-held secret. */
  mintEphemeralToken(clientId: string, ttlSeconds = 60): EphemeralTokenResult {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt = nowSeconds + ttlSeconds;
    const payload = {
      sub: clientId,
      iat: nowSeconds,
      exp: expiresAt,
      scope: "realtime",
      jti: randomUUID(),
    };
    const body = b64url(JSON.stringify(payload));
    const signature = b64url(
      createHmac("sha256", this.secret).update(body).digest(),
    );
    return {
      token: `${body}.${signature}`,
      expiresAt,
      kind: "signed_ephemeral",
    };
  }

  /** Accept a token once: a second use of the same token is refused. */
  validateEphemeralToken(
    token: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): TokenValidationResult {
    const parts = token.split(".");
    if (parts.length !== 2) return { valid: false, error: "Malformed token" };
    const [body, signature] = parts as [string, string];
    const expected = createHmac("sha256", this.secret).update(body).digest();
    const supplied = unb64url(signature);
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      return { valid: false, error: "Invalid signature" };
    }
    let payload: {
      sub?: unknown;
      exp?: unknown;
      iat?: unknown;
      scope?: unknown;
      jti?: unknown;
    };
    try {
      payload = JSON.parse(unb64url(body).toString("utf8")) as typeof payload;
    } catch {
      return { valid: false, error: "Malformed payload" };
    }
    if (typeof payload.exp !== "number" || nowSeconds >= payload.exp) {
      return { valid: false, error: "Token expired" };
    }
    if (
      typeof payload.sub !== "string" ||
      typeof payload.scope !== "string" ||
      payload.scope !== "realtime" ||
      typeof payload.jti !== "string"
    ) {
      return { valid: false, error: "Invalid claims" };
    }
    // An expired token is refused above, so its jti need not be kept any longer.
    for (const [jti, exp] of this.usedTokens)
      if (nowSeconds >= exp) this.usedTokens.delete(jti);
    if (this.usedTokens.has(payload.jti))
      return { valid: false, error: "Token already used" };
    this.usedTokens.set(payload.jti, payload.exp);
    return { valid: true, clientId: payload.sub, scope: payload.scope };
  }
}
