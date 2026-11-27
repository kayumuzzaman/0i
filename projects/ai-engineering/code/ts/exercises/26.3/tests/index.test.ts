import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 26.3: VAD Energy Threshold", () => {
  it("classifies silence frame below threshold as non-speech", () => {
    const silence = [0.01, -0.01, 0.005, 0.0];
    const res = exMod.computeVadEnergy(silence, 0.05);
    expect(res.isSpeech).toBe(false);
    expect(res.rms).toBeLessThan(0.05);
    expect(res.rms).toBeCloseTo(0.0075, 4);
  });

  it("classifies speech frame above threshold as speech", () => {
    const speech = [0.2, 0.3, -0.25, -0.3];
    const res = exMod.computeVadEnergy(speech, 0.05);
    expect(res.isSpeech).toBe(true);
    expect(res.rms).toBeGreaterThan(0.05);
    expect(res.rms).toBeCloseTo(0.2658, 3);
  });

  it("respects custom energy threshold", () => {
    const frame = [0.08, -0.08]; // RMS = 0.08
    expect(exMod.computeVadEnergy(frame, 0.05).isSpeech).toBe(true);
    expect(exMod.computeVadEnergy(frame, 0.1).isSpeech).toBe(false);
  });

  it("handles empty samples safely", () => {
    const res = exMod.computeVadEnergy([], 0.05);
    expect(res.isSpeech).toBe(false);
    expect(res.rms).toBe(0);
  });
});
