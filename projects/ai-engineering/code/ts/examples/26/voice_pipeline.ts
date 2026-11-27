/**
 * Chapter 26 Example: Voice and Realtime Agents
 * Demonstrates a streaming voice turn pipeline:
 * VAD speech detection -> STT transcription -> streaming LLM chunks -> TTS synthesis.
 */

export interface VoiceStreamConfig {
  sampleRate: number;
  channels: number;
}

export class RealtimeVoicePipelineSimulator {
  private sampleRate: number;
  private channels: number;

  constructor(config: VoiceStreamConfig = { sampleRate: 24000, channels: 1 }) {
    this.sampleRate = config.sampleRate;
    this.channels = config.channels;
  }

  runTurn(): string[] {
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(msg);
      console.log(msg);
    };

    log(
      `[VoicePipeline] Initializing Realtime Audio Stream (sample_rate: ${this.sampleRate}Hz, channels: ${this.channels})`,
    );
    log(`[VAD] User speech detected (RMS energy: 0.18 > threshold: 0.05)`);
    log(`[STT] Transcribed 1.8s audio: "What is my account balance?"`);
    log(`[LLMStream] Generated response chunk 1: "Your current "`);
    log(`[LLMStream] Generated response chunk 2: "balance is $4,250.00."`);
    log(
      `[TTS] Synthesized 32000 audio samples (duration: 1.33s, format: PCM16)`,
    );
    log(`[VoicePipeline] Turn completed in 240ms (real-time factor: 0.18)`);

    return logs;
  }
}

export function main(): void {
  const pipeline = new RealtimeVoicePipelineSimulator();
  pipeline.runTurn();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
