import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 26.1: Audio Chunk Resampler", () => {
  it("downsamples 48kHz PCM buffer to 16kHz", () => {
    // 480 samples = 10ms at 48kHz
    const input = Array.from({ length: 480 }, (_, i) =>
      Math.sin((i / 480) * Math.PI * 2),
    );
    const output = exMod.resampleAudioChunk(input, 48000, 16000);

    // 160 samples = 10ms at 16kHz
    expect(output.length).toBe(160);
    expect(output[0]).toBe(0);
  });

  it("upsamples 16kHz PCM buffer to 24kHz", () => {
    // 160 samples at 16kHz
    const input = Array.from(
      { length: 160 },
      (_, i) => 0.5 * (i % 2 === 0 ? 1 : -1),
    );
    const output = exMod.resampleAudioChunk(input, 16000, 24000);

    // 240 samples at 24kHz
    expect(output.length).toBe(240);
  });

  it("returns identical copy when rates match or input is empty", () => {
    expect(exMod.resampleAudioChunk([], 48000, 16000)).toEqual([]);
    const same = [0.1, -0.2, 0.3];
    expect(exMod.resampleAudioChunk(same, 16000, 16000)).toEqual(same);
  });

  it("interpolates between the neighbours", () => {
    expect(exMod.resampleAudioChunk([0, 1], 1, 2)).toEqual([0, 0.5, 1, 1]);
    expect(exMod.resampleAudioChunk([0, 0.1, 0.2, 0.3], 2, 1)).toEqual([
      0, 0.2,
    ]);
    expect(exMod.resampleAudioChunk([0, 1, 0], 2, 3)).toEqual([
      0, 0.6667, 0.6667, 0,
    ]);
  });
});
