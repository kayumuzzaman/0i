/**
 * Exercise 40.3 Solution: Voice Transcription & Ambient Scheduled Digest Trigger
 */

export interface TelemetrySignal {
  timestamp: number;
  subsystem: string;
  metric: string;
  value: number;
  isAlert: boolean;
}

export class AmbientVoiceDigestService {
  transcribeAudioPayload(audioBytesBase64: string): {
    transcript: string;
    durationSec: number;
  } {
    if (!audioBytesBase64) throw new Error("Empty audio buffer");
    const len = Buffer.from(audioBytesBase64, "base64").length;
    return {
      transcript:
        "Operator voice memo: Investigating elevated memory usage in redis cluster.",
      durationSec: Math.max(1, Math.round(len / 16000)),
    };
  }

  aggregateSignalsIntoDigest(
    teamId: string,
    signals: TelemetrySignal[],
  ): {
    digestTitle: string;
    totalSignals: number;
    alertCount: number;
    summary: string;
  } {
    const alerts = signals.filter((s) => s.isAlert);
    // Sorted, so the digest does not depend on the order the signals arrived in.
    const subsystems = [...new Set(signals.map((s) => s.subsystem))].sort();

    return {
      digestTitle: `Ambient Daily Digest: Team ${teamId}`,
      totalSignals: signals.length,
      alertCount: alerts.length,
      summary: `Monitored ${subsystems.join(", ")}. Generated ${alerts.length} anomaly warnings from ${signals.length} data points.`,
    };
  }
}
