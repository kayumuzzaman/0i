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
    // TODO: Transcribe audio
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
    // TODO: Aggregate signals into digest summary
    return { digestTitle: "", totalSignals: 0, alertCount: 0, summary: "" };
  }
}
