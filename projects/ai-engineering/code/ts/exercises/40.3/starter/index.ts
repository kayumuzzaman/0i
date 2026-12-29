/**
 * Exercise 40.3 Starter: Voice Transcription & Ambient Scheduled Digest Trigger
 */

export interface TelemetrySignal {
  timestamp: number;
  subsystem: string;
  metric: string;
  value: number;
  isAlert: boolean;
}

export class AmbientVoiceDigestService {
  transcribeAudioPayload(_audioBytesBase64: string): {
    transcript: string;
    durationSec: number;
  } {
    // TODO: A stand-in for a speech model. Throw on an empty payload. Otherwise
    // return the transcript "Operator voice memo: Investigating elevated memory
    // usage in redis cluster." and a duration of one second per 16,000 decoded
    // bytes, rounded, and at least 1.
    return { transcript: "", durationSec: 0 };
  }

  aggregateSignalsIntoDigest(
    _teamId: string,
    _signals: TelemetrySignal[],
  ): {
    digestTitle: string;
    totalSignals: number;
    alertCount: number;
    summary: string;
  } {
    // TODO: Title "Ambient Daily Digest: Team <id>". Count the signals and the
    // alerts. Summary: "Monitored <subsystems>. Generated <alerts> anomaly
    // warnings from <signals> data points.", with each subsystem named once,
    // sorted and joined by ", ".
    return { digestTitle: "", totalSignals: 0, alertCount: 0, summary: "" };
  }
}
