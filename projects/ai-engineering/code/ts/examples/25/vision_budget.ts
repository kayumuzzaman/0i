/**
 * Chapter 25: what an image costs, by each provider's published rule.
 *
 *   node examples/25/vision_budget.ts
 *
 * Every rule below is transcribed from the provider's documentation, checked
 * 27 December 2026, and is checked here against the worked examples that the
 * documentation itself prints. Nothing is sent to a model: these are the
 * numbers you budget with before you send anything.
 */

// #region openai
/** OpenAI patch-based models: 32 px patches, a patch budget, a multiplier. */
export function openaiPatchTokens(
  w: number,
  h: number,
  budget = 2500,
  multiplier = 1.2,
) {
  const patches = (a: number, b: number) =>
    Math.ceil(a / 32) * Math.ceil(b / 32);
  let [rw, rh] = [w, h];
  if (patches(w, h) > budget) {
    // The guide's shrink factor, then a small adjustment until it fits.
    let scale = Math.sqrt((32 * 32 * budget) / (w * h));
    [rw, rh] = [Math.floor(w * scale), Math.floor(h * scale)];
    while (patches(rw, rh) > budget) {
      scale -= 0.0001;
      [rw, rh] = [Math.floor(w * scale), Math.floor(h * scale)];
    }
  }
  return {
    size: `${rw}x${rh}`,
    tokens: Math.ceil(patches(rw, rh) * multiplier),
  };
}

/** OpenAI tile-based models (gpt-4o, gpt-4.1): 85 base + 170 per 512 px tile. */
export function openaiTileTokens(
  w: number,
  h: number,
  base = 85,
  perTile = 170,
) {
  const fit = Math.min(1, 2048 / w, 2048 / h);
  let [rw, rh] = [Math.floor(w * fit), Math.floor(h * fit)];
  if (Math.min(rw, rh) > 768) {
    const f = 768 / Math.min(rw, rh);
    [rw, rh] = rw <= rh ? [768, Math.floor(rh * f)] : [Math.floor(rw * f), 768];
  }
  return {
    size: `${rw}x${rh}`,
    tokens: base + Math.ceil(rw / 512) * Math.ceil(rh / 512) * perTile,
  };
}
// #endregion openai

// #region claude
/** Claude: 28 px visual tokens, a long-edge cap and a token cap per tier. */
export function claudeTokens(w: number, h: number, tier: "standard" | "high") {
  const [maxEdge, maxTokens] = tier === "high" ? [2576, 4784] : [1568, 1568];
  const tokens = (a: number, b: number) =>
    Math.ceil(a / 28) * Math.ceil(b / 28);
  if (Math.max(w, h) <= maxEdge && tokens(w, h) <= maxTokens) {
    return { size: "not resized", tokens: tokens(w, h) };
  }
  // Keep the aspect ratio: the largest long edge whose short edge fits the cap.
  const wide = w >= h;
  const [long, short] = wide ? [w, h] : [h, w];
  for (let edge = Math.min(maxEdge, long); edge > 0; edge--) {
    const other = Math.floor((edge * short) / long + 0.5);
    const [rw, rh] = wide ? [edge, other] : [other, edge];
    if (tokens(rw, rh) <= maxTokens)
      return { size: `${rw}x${rh}`, tokens: tokens(rw, rh) };
  }
  throw new Error("unreachable");
}
// #endregion claude

// #region gemini
/** Gemini's tile rule: 258 tokens per tile; small images are one tile. */
export function geminiTileTokens(w: number, h: number) {
  if (w <= 384 && h <= 384) return { tiles: 1, tokens: 258 };
  const unit = Math.floor(Math.min(w, h) / 1.5);
  const tiles = Math.ceil(w / unit) * Math.ceil(h / unit);
  return { tiles, tokens: tiles * 258 };
}
// #endregion gemini

function pad(s: string | number, n: number): string {
  return String(s).padEnd(n);
}

// #region main
function main(): void {
  console.log(
    "== 1. Do the rules reproduce the providers' own worked examples?",
  );
  const checks: [string, string, string][] = [
    [
      "OpenAI gpt-6-astra high 1024x1024",
      String(openaiPatchTokens(1024, 1024).tokens),
      "1229",
    ],
    [
      "OpenAI gpt-6-astra high 2048x2048",
      `${openaiPatchTokens(2048, 2048).tokens} at ${openaiPatchTokens(2048, 2048).size}`,
      "3000 at 1600x1600",
    ],
    [
      "OpenAI gpt-6-astra high 4096x512",
      String(openaiPatchTokens(4096, 512).tokens),
      "2458",
    ],
    [
      "Claude standard 1920x1080",
      `${claudeTokens(1920, 1080, "standard").tokens} at ${claudeTokens(1920, 1080, "standard").size}`,
      "1560 at 1456x819",
    ],
    [
      "Claude standard 2000x1500",
      `${claudeTokens(2000, 1500, "standard").tokens} at ${claudeTokens(2000, 1500, "standard").size}`,
      "1564 at 1269x952",
    ],
    [
      "Claude high-res 3840x2160",
      `${claudeTokens(3840, 2160, "high").tokens} at ${claudeTokens(3840, 2160, "high").size}`,
      "4784 at 2576x1449",
    ],
    [
      "Claude 1092x1092",
      String(claudeTokens(1092, 1092, "standard").tokens),
      "1521",
    ],
    ["Gemini 960x540 tiles", String(geminiTileTokens(960, 540).tiles), "6"],
  ];
  for (const [name, got, want] of checks) {
    console.log(
      `${pad(name, 36)} ${pad(got, 20)} documented ${pad(want, 18)} ${got === want ? "ok" : "MISMATCH"}`,
    );
  }

  console.log("\n== 2. Kestrel's images, in input tokens per image");
  const images: [string, number, number][] = [
    ["A4 scan at 300 dpi", 2480, 3508],
    ["dashboard screenshot", 1920, 1080],
    ["whiteboard phone photo", 3024, 4032],
    ["avatar thumbnail", 256, 256],
  ];
  console.log(
    `${pad("image", 24)}${pad("size", 11)}${pad("gpt-6-astra", 13)}${pad("gpt-4.1", 9)}${pad("Claude std", 12)}${pad("Claude high", 13)}Gemini tiles`,
  );
  for (const [name, w, h] of images) {
    console.log(
      pad(name, 24) +
        pad(`${w}x${h}`, 11) +
        pad(openaiPatchTokens(w, h).tokens, 13) +
        pad(openaiTileTokens(w, h).tokens, 9) +
        pad(claudeTokens(w, h, "standard").tokens, 12) +
        pad(claudeTokens(w, h, "high").tokens, 13) +
        geminiTileTokens(w, h).tokens,
    );
  }

  console.log("\n== 3. Bytes on the wire: base64 adds a third");
  for (const mb of [2.4, 7.9]) {
    const encoded = Math.ceil((mb * 1_000_000) / 3) * 4;
    console.log(
      `${mb} MB file -> ${(encoded / 1_000_000).toFixed(2)} MB as base64 (Claude API limit 10 MB base64, Gemini inline 20 MB per request)`,
    );
  }

  console.log("\n== 4. A 12-minute incident screen recording on Gemini");
  const seconds = 12 * 60;
  for (const [label, fps, perFrame] of [
    ["1 fps, default resolution", 1, 258],
    ["1 fps, low resolution", 1, 66],
    ["0.2 fps, default resolution", 0.2, 258],
  ] as const) {
    const tokens = Math.round(seconds * fps * perFrame + seconds * 32);
    console.log(
      `${pad(label, 30)} ${Math.round(seconds * fps)} frames  ${tokens} tokens (frames + 32 audio tokens/s)`,
    );
  }
}
// #endregion main

if (import.meta.url === `file://${process.argv[1]}`) main();
