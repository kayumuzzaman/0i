import { expect, it } from "vitest";
import { complete, PINNED_OLLAMA_MODEL, PROMPT } from "../complete.ts";

// Tag: local. Needs Ollama running with the pinned model pulled; run with
// `LIVE=1 pnpm test:local`. Without LIVE=1 it is skipped, so it never touches the network.
it.skipIf(process.env.LIVE !== "1")(
  `local: ${PINNED_OLLAMA_MODEL} answers within the cap`,
  async () => {
    const result = await complete(
      { prompt: PROMPT, maxOutput: 64, trial: 0, temperature: 0.2 },
      { ...process.env, LIVE: "1", BACKEND: "ollama" },
    );
    expect(result.text.length).toBeGreaterThan(0);
    expect(["stop", "length"]).toContain(result.reason);
  },
  120000,
);
