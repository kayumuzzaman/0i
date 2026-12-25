import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ServiceModule from "../solution/service.ts";

const serviceMod = await load<typeof ServiceModule>("service");

describe("Project F Acceptance: voice assistant over typed provider seams", () => {
  it("runs a recorded-audio turn through genuine STT -> LLM -> TTS seams", async () => {
    const providers = serviceMod.createFixtureProviders();
    const service = new serviceMod.VoiceAssistantService({
      stt: providers.stt,
      llm: providers.llm,
      tts: providers.tts,
    });
    const [first, second] = providers.fixtures;

    const result = await service.processPipelineTurn(first.clip);
    expect(result.transcript).toBe(first.transcript);
    expect(result.replyText).toBe(first.reply);
    expect(result.audioDurationSeconds).toBeGreaterThan(0);
    expect(result.synthesizedSamples).toBe(
      Math.round(first.ttsDurationSeconds * first.clip.sampleRateHz),
    );
    expect(result.mode).toBe("recorded-fixture");
    expect(providers.sttCalls).toBe(1);
    expect(providers.llmCalls).toBe(1);
    expect(providers.ttsCalls).toBe(1);

    const other = await service.processPipelineTurn(second.clip);
    expect(other.transcript).not.toBe(result.transcript);
    expect(other.replyText).toBe(second.reply);
    expect(providers.sttCalls).toBe(2);
  });

  it("fails closed without injected providers", async () => {
    const service = new serviceMod.VoiceAssistantService();
    await expect(
      service.processPipelineTurn({
        id: "c",
        sampleRateHz: 16000,
        samples: new Float32Array([0.1]),
      }),
    ).rejects.toThrow(/No STT\/LLM\/TTS provider configured/);
  });

  it("Mutation: unrecorded audio never yields a canned transcript", async () => {
    const providers = serviceMod.createFixtureProviders();
    const service = new serviceMod.VoiceAssistantService({
      stt: providers.stt,
      llm: providers.llm,
      tts: providers.tts,
    });
    await expect(
      service.processPipelineTurn({
        id: "unknown",
        sampleRateHz: 16000,
        samples: new Float32Array([9, 9, 9]),
      }),
    ).rejects.toThrow(/no recorded transcript/);
    expect(providers.llmCalls).toBe(0);
    expect(providers.ttsCalls).toBe(0);
  });

  it("cancels playback on barge-in and explicit interruption", () => {
    const service = new serviceMod.VoiceAssistantService();
    service.startPlayback();
    expect(service.playbackActive).toBe(true);
    expect(service.state).toBe("speaking");

    const bargeIn = service.handleRealtimeEvent({ type: "user_speech_start" });
    expect(bargeIn.playbackActive).toBe(false);
    expect(bargeIn.state).toBe("listening");

    service.startPlayback();
    const interrupt = service.handleRealtimeEvent({ type: "interrupt" });
    expect(interrupt.playbackActive).toBe(false);
    expect(interrupt.state).toBe("interrupted");

    // The microphone sends chunks all the time. They must not stop the assistant.
    service.startPlayback();
    const chunk = { type: "audio_chunk", data: new Float32Array(480) } as const;
    expect(service.handleRealtimeEvent(chunk)).toEqual({
      state: "speaking",
      playbackActive: true,
    });
  });

  it("executes voice tools with spoken summaries", () => {
    const service = new serviceMod.VoiceAssistantService();
    const order = service.executeVoiceTool("check_order_status", {
      orderId: "ORD-9821",
    });
    expect(order.result).toContain("ORD-9821");
    expect(order.result).toContain("shipped");
    expect(order.spokenSummary).toContain("ORD-9821");

    const booking = service.executeVoiceTool("book_appointment", {
      customer: "Amara",
      date: "2026-11-25",
      time: "14:00",
    });
    expect(booking.result).toContain("2026-11-25");
    expect(booking.spokenSummary).toContain("Amara");
  });

  it("mints and validates HMAC-signed short-lived tokens", () => {
    const service = new serviceMod.VoiceAssistantService({
      secret: "server-secret-a",
    });
    const now = Math.floor(Date.now() / 1000);
    const ttl = 60;
    const session = service.mintEphemeralToken("browser_client_42", ttl);

    expect(session.kind).toBe("signed_ephemeral");
    expect(session.token.split(".")).toHaveLength(2);
    expect(session.expiresAt).toBeGreaterThanOrEqual(now + ttl - 2);
    expect(session.expiresAt).toBeLessThanOrEqual(now + ttl + 2);

    const valid = service.validateEphemeralToken(session.token, now);
    expect(valid.valid).toBe(true);
    expect(valid.clientId).toBe("browser_client_42");
    expect(valid.scope).toBe("realtime");
    // The token opens one session: a copy of it is worth nothing.
    expect(service.validateEphemeralToken(session.token, now)).toEqual({
      valid: false,
      error: "Token already used",
    });
    const next = service.mintEphemeralToken("browser_client_42", ttl);
    expect(service.validateEphemeralToken(next.token, now).valid).toBe(true);

    const expired = service.validateEphemeralToken(
      session.token,
      now + ttl + 5,
    );
    expect(expired.valid).toBe(false);
    expect(expired.error).toMatch(/expired/i);

    const [body, signature] = session.token.split(".") as [string, string];
    expect(
      service.validateEphemeralToken(`${body}.bad${signature.slice(4)}`, now)
        .valid,
    ).toBe(false);
    expect(
      service.validateEphemeralToken(`${`${body}x`}.${signature}`, now).valid,
    ).toBe(false);
    expect(service.validateEphemeralToken("not-a-token", now).valid).toBe(
      false,
    );
    // "a" is not valid base64: refused like any other wrong signature.
    expect(service.validateEphemeralToken(`${body}.a`, now).error).toMatch(
      /signature/i,
    );

    const other = new serviceMod.VoiceAssistantService({
      secret: "server-secret-b",
    });
    expect(other.validateEphemeralToken(session.token, now).error).toMatch(
      /signature/i,
    );

    // No secret given: every service makes its own, so nobody can know it.
    const first = new serviceMod.VoiceAssistantService();
    const second = new serviceMod.VoiceAssistantService();
    const { token } = first.mintEphemeralToken("browser_client_42", ttl);
    expect(second.validateEphemeralToken(token, now).error).toMatch(
      /signature/i,
    );
    expect(first.validateEphemeralToken(token, now).valid).toBe(true);
  });
});
