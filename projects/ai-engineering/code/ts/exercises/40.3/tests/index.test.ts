import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 40.3: Voice Transcription & Ambient Digest", () => {
  it("transcribes audio payloads and estimates duration", () => {
    const svc = new exMod.AmbientVoiceDigestService();
    const fakeBase64 = Buffer.from("audio-bytes-16000-hz-sample-data").toString(
      "base64",
    );
    const voice = svc.transcribeAudioPayload(fakeBase64);
    expect(voice.transcript).toContain("Operator voice memo");
    expect(voice.durationSec).toBeGreaterThan(0);
  });

  it("aggregates multi-subsystem telemetry signals into structured digest", () => {
    const svc = new exMod.AmbientVoiceDigestService();
    const signals: ExModule.TelemetrySignal[] = [
      {
        timestamp: 1,
        subsystem: "redis",
        metric: "mem_used",
        value: 85,
        isAlert: true,
      },
      {
        timestamp: 2,
        subsystem: "redis",
        metric: "evictions",
        value: 12,
        isAlert: true,
      },
      {
        timestamp: 3,
        subsystem: "postgres",
        metric: "active_conn",
        value: 30,
        isAlert: false,
      },
    ];

    const digest = svc.aggregateSignalsIntoDigest("data-platform", signals);
    expect(digest.totalSignals).toBe(3);
    expect(digest.alertCount).toBe(2);
    expect(digest.summary).toContain("redis, postgres");
    expect(digest.summary).toContain("2 anomaly warnings");
  });
});
