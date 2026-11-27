import { readFileSync } from "node:fs";

export type Reply = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  stopReason: string;
};
export type Call = (modelId: string, prompt: string) => Promise<Reply>;
export type Prices = Record<string, { priceIn: number; priceOut: number }>;

const recording = JSON.parse(
  readFileSync(
    new URL(
      "../../../../assets/data/chapter06-lab-recording.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  provenance: string;
  prompt: string;
  models: Record<
    string,
    { priceIn: number; priceOut: number; reply?: Reply; error?: string }
  >;
};

export const PROMPT = recording.prompt;
export const PROVENANCE = recording.provenance;
/** The EXAMPLE prices, in USD per million tokens, for the recorded model names. */
export const PRICES: Prices = Object.fromEntries(
  Object.entries(recording.models).map(([id, m]) => [
    id,
    { priceIn: m.priceIn, priceOut: m.priceOut },
  ]),
);

/**
 * Replays a recording. It never touches the network: to compare real models, pass your own
 * `Call` (Chapter 7 covers provider SDKs) and the real prices from your provider's page.
 */
export const recordedCall: Call = async (modelId, prompt) => {
  const entry = Object.hasOwn(recording.models, modelId)
    ? recording.models[modelId]
    : undefined;
  if (!entry) throw new Error(`no recording for model ${modelId}`);
  if (prompt !== PROMPT) throw new Error("no recording for this prompt");
  if (entry.error) throw new Error(entry.error);
  return { ...(entry.reply as Reply) };
};
