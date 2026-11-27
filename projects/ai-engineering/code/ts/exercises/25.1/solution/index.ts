/**
 * Exercise 25.1 Solution: vision token calculator (tile-based example).
 *
 * EXAMPLE (checked 24 Nov 2026): the 85-base / 170-per-tile rule applies to the
 * gpt-4o / gpt-4.1 family with detail high or auto. OpenAI's guide resizes before
 * counting tiles: fit inside 2048x2048, then (if the shortest side still exceeds
 * 768px) scale it to 768 and round down the other side. Newer models use 32px
 * patches with per-model multipliers instead, so this is not a universal price.
 */

const MAX_DIMENSION = 2048;
const SHORTEST_SIDE = 768;
const TILE_SIZE = 512;
const BASE_TOKENS = 85;
const TILE_TOKENS = 170;

function resizedDimensions(width: number, height: number): [number, number] {
  if (width <= 0 || height <= 0) {
    throw new Error("Image dimensions must be positive");
  }

  const scale = Math.min(1, MAX_DIMENSION / width, MAX_DIMENSION / height);
  let w = Math.max(1, Math.floor(width * scale));
  let h = Math.max(1, Math.floor(height * scale));

  const shortest = Math.min(w, h);
  if (shortest > SHORTEST_SIDE) {
    const factor = SHORTEST_SIDE / shortest;
    if (w <= h) {
      [w, h] = [SHORTEST_SIDE, Math.max(1, Math.floor(h * factor))];
    } else {
      [w, h] = [Math.max(1, Math.floor(w * factor)), SHORTEST_SIDE];
    }
  }
  return [w, h];
}

export function calculateImageTokens(
  width: number,
  height: number,
  detail: "low" | "high",
): number {
  if (detail === "low") {
    return BASE_TOKENS;
  }

  const [w, h] = resizedDimensions(width, height);
  const tiles = Math.ceil(w / TILE_SIZE) * Math.ceil(h / TILE_SIZE);
  return BASE_TOKENS + tiles * TILE_TOKENS;
}
