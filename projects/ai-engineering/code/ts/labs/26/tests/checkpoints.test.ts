import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/voice_pipeline.ts";

const labMod = await load<typeof LabModule>("voice_pipeline");

describe("Lab 26: Realtime Voice Pipeline", () => {
  it("Checkpoint 1: Buffers audio chunks and detects speech start via VAD energy threshold", () => {
    const pipeline = new labMod.RealtimeVoicePipeline({
      vadThreshold: 0.05,
      sampleRate: 24000,
    });

    // Silence frame (low energy)
    const silenceFrame = [0.01, -0.01, 0.005, -0.005, 0.01];
    const res1 = pipeline.processIncomingAudio(silenceFrame);
    expect(res1.isSpeech).toBe(false);
    expect(pipeline.isSpeechActive).toBe(false);
    expect(res1.bufferLength).toBe(5);

    // Speech frame (energy exceeding 0.05)
    const speechFrame = [0.25, -0.2, 0.3, -0.25, 0.18];
    const res2 = pipeline.processIncomingAudio(speechFrame);
    expect(res2.isSpeech).toBe(true);
    expect(pipeline.isSpeechActive).toBe(true);
    expect(res2.bufferLength).toBe(10);
    expect(pipeline.audioBuffer.length).toBe(10);
  });

  it("Checkpoint 2: Executes turn pipeline (STT -> LLM response -> TTS audio output) and tracks latency / RTF", () => {
    const pipeline = new labMod.RealtimeVoicePipeline({
      vadThreshold: 0.05,
      sampleRate: 24000,
    });
    // Ingest some speech audio
    pipeline.processIncomingAudio([0.2, -0.2, 0.25, -0.25]);

    const turn = pipeline.executeTurn("What is my account balance?");
    expect(turn.transcription).toBe("What is my account balance?");
    expect(turn.responseChunks.length).toBeGreaterThan(0);
    expect(turn.responseText).toBe(turn.responseChunks.join(""));
    expect(turn.synthesizedSamples).toBe(32000);
    expect(turn.audioDurationSec).toBe(1.33);
    expect(turn.latencyMs).toBe(240);
    // The real-time factor is the synthesis time over the audio it made, not the turn latency.
    expect(turn.synthesisMs).toBe(133);
    expect(turn.rtf).toBe(0.1);
    // Audio buffer cleared after turn
    expect(pipeline.audioBuffer.length).toBe(0);
  });

  it("Checkpoint 3: Interruption handling: aborts playback and resets speech state on barge-in", () => {
    const pipeline = new labMod.RealtimeVoicePipeline({
      vadThreshold: 0.05,
      sampleRate: 24000,
    });

    // Assistant starts playback/streaming
    pipeline.startAssistantStreaming();
    expect(pipeline.isAssistantSpeaking).toBe(true);

    // Background noise (below threshold) should NOT interrupt
    const quietNoise = [0.01, 0.02, -0.01, 0.0];
    const quietResult =
      pipeline.handleIncomingFrameWithInterruption(quietNoise);
    expect(quietResult.interrupted).toBe(false);
    expect(quietResult.cancelPlayback).toBe(false);
    expect(pipeline.isAssistantSpeaking).toBe(true);

    // User speaks (above threshold) during assistant playback -> triggers interruption
    const userBargeIn = [0.35, -0.4, 0.3, -0.25];
    const bargeInResult =
      pipeline.handleIncomingFrameWithInterruption(userBargeIn);
    expect(bargeInResult.interrupted).toBe(true);
    expect(bargeInResult.cancelPlayback).toBe(true);
    expect(pipeline.isAssistantSpeaking).toBe(false);
    expect(pipeline.playbackCancelled).toBe(true);
    expect(pipeline.wasInterrupted).toBe(true);
  });
});
