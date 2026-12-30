/**
 * Chapter 26: an energy voice activity detector on real PCM samples.
 *
 *   node examples/26/vad.ts
 *
 * The audio is synthesised here, deterministically, so both tracks see the
 * same 16-bit samples: room noise, a phrase, a 350 ms breath, a second
 * phrase, silence, and a 60 ms door click. Speech is a stand-in: harmonics
 * with a syllable-rate envelope, not a recording of a voice. The detector is
 * the real thing, the same shape as the one in front of every cascade.
 */

export const SAMPLE_RATE = 16_000; // what most speech recognisers want
export const FRAME = 320; // 20 ms at 16 kHz

// #region signal
/** Park-Miller minimal standard generator: exact in both languages. */
function noiseSource(seed: number): () => number {
  let x = seed;
  return () => {
    x = (48271 * x) % 2147483647;
    return (x / 2147483647) * 2 - 1;
  };
}

export function synthesise(): Int16Array {
  const seconds = 4.6;
  const n = Math.round(seconds * SAMPLE_RATE);
  const out = new Int16Array(n);
  const noise = noiseSource(2026);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let x = 0.004 * noise(); // air conditioning
    const speaking = (t >= 0.6 && t < 1.8) || (t >= 2.15 && t < 3.0);
    if (speaking) {
      const syllables = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t); // about four a second
      const voice =
        Math.sin(2 * Math.PI * 140 * t) +
        0.5 * Math.sin(2 * Math.PI * 280 * t) +
        0.25 * Math.sin(2 * Math.PI * 420 * t);
      x += 0.16 * syllables * voice;
    }
    if (t >= 3.9 && t < 3.96) x += 0.3 * noise(); // a door click
    out[i] = Math.max(-32768, Math.min(32767, Math.floor(x * 32767 + 0.5)));
  }
  return out;
}
// #endregion signal

// #region detector
/** Root-mean-square level of one frame, in dB relative to full scale. */
export function frameDbfs(samples: Int16Array, start: number): number {
  let sum = 0;
  for (let i = start; i < start + FRAME; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / FRAME);
  return rms === 0 ? -120 : 20 * Math.log10(rms / 32768);
}

export interface VadConfig {
  startDb: number; // a frame louder than this may start speech
  stopDb: number; // a frame quieter than this counts as silence (hysteresis)
  hangoverMs: number; // silence needed before the turn ends
  minSpeechMs: number; // shorter bursts are noise, not speech
}

/** Returns speech segments and the moment each end-of-turn was decided. */
export function detect(samples: Int16Array, cfg: VadConfig) {
  const frames = Math.floor(samples.length / FRAME);
  const ms = (f: number) => f * 20;
  const segments: { startMs: number; endMs: number; decidedMs: number }[] = [];
  let start = -1;
  let lastLoud = -1;
  for (let f = 0; f < frames; f++) {
    const db = frameDbfs(samples, f * FRAME);
    if (start < 0) {
      if (db > cfg.startDb) [start, lastLoud] = [f, f];
      continue;
    }
    if (db > cfg.stopDb) lastLoud = f;
    if (ms(f - lastLoud) >= cfg.hangoverMs) {
      if (ms(lastLoud + 1 - start) >= cfg.minSpeechMs) {
        segments.push({
          startMs: ms(start),
          endMs: ms(lastLoud + 1),
          decidedMs: ms(f + 1),
        });
      }
      start = -1;
    }
  }
  // The audio ended before the hang-over did: whatever was said so far is still speech.
  if (start >= 0 && ms(lastLoud + 1 - start) >= cfg.minSpeechMs) {
    segments.push({
      startMs: ms(start),
      endMs: ms(lastLoud + 1),
      decidedMs: ms(frames),
    });
  }
  return segments;
}
// #endregion detector

// #region main
function main(): void {
  const samples = synthesise();
  const frames = Math.floor(samples.length / FRAME);
  console.log(
    `${samples.length} samples at ${SAMPLE_RATE} Hz = ${samples.length / SAMPLE_RATE} s, ${frames} frames of 20 ms`,
  );
  console.log(
    `bytes: ${SAMPLE_RATE * 2} per second as 16-bit mono PCM, ${FRAME * 2} per frame, ${Math.ceil((SAMPLE_RATE * 2) / 3) * 4} per second as base64`,
  );

  console.log("\nlevel every 100 ms (dBFS, loudest 20 ms frame in each):");
  const strip: string[] = [];
  for (let f = 0; f < frames; f += 5) {
    let loudest = -120;
    for (let k = f; k < Math.min(f + 5, frames); k++)
      loudest = Math.max(loudest, frameDbfs(samples, k * FRAME));
    strip.push(loudest > -35 ? "#" : loudest > -45 ? "+" : ".");
  }
  console.log(strip.join(""));
  console.log(
    `room noise ${frameDbfs(samples, 0).toFixed(1)} dBFS; speech ${frameDbfs(samples, 50 * FRAME).toFixed(1)} dBFS; click ${frameDbfs(samples, 196 * FRAME).toFixed(1)} dBFS`,
  );

  for (const hangoverMs of [200, 600]) {
    for (const minSpeechMs of [0, 120]) {
      const cfg = { startDb: -35, stopDb: -40, hangoverMs, minSpeechMs };
      const segs = detect(samples, cfg);
      console.log(
        `\nhang-over ${hangoverMs} ms, minimum speech ${minSpeechMs} ms -> ${segs.length} turn(s)`,
      );
      for (const s of segs) {
        console.log(
          `  speech ${s.startMs}-${s.endMs} ms; end of turn decided at ${s.decidedMs} ms (${s.decidedMs - s.endMs} ms after the last word)`,
        );
      }
    }
  }
}
// #endregion main

if (import.meta.url === `file://${process.argv[1]}`) main();
