import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 26.2: Interruption Detector", () => {
  const speechFrame = [0.2, -0.25, 0.3, -0.22]; // RMS ~ 0.245 > 0.05
  const silenceFrame = [0.01, -0.01, 0.005, 0.0]; // RMS < 0.05

  it("detects interruption and cancels playback when user speaks during assistant playback", () => {
    const res = exMod.detectInterruption(speechFrame, true, 0.05);
    expect(res.interrupt).toBe(true);
    expect(res.cancelPlayback).toBe(true);
    expect(res.rms).toBeGreaterThan(0.05);
  });

  it("ignores background noise when assistant is speaking", () => {
    const res = exMod.detectInterruption(silenceFrame, true, 0.05);
    expect(res.interrupt).toBe(false);
    expect(res.cancelPlayback).toBe(false);
  });

  it("does not trigger interruption when assistant is not speaking", () => {
    const res = exMod.detectInterruption(speechFrame, false, 0.05);
    expect(res.interrupt).toBe(false);
    expect(res.cancelPlayback).toBe(false);
    expect(res.rms).toBeGreaterThan(0.05);
  });

  it("handles empty audio frame safely", () => {
    const res = exMod.detectInterruption([], true, 0.05);
    expect(res.interrupt).toBe(false);
    expect(res.cancelPlayback).toBe(false);
    expect(res.rms).toBe(0);
  });
});
