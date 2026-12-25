import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 38.3: LiteLLM Sidecar Adapter", () => {
  it("successfully connects to primary model on initial try", async () => {
    const adapter = new exMod.LiteLlmSidecarAdapter("http://localhost:4000");
    const res = await adapter.sendChat("Hello world", { model: "gpt-6-luna" });
    expect(res.reply).toContain("gpt-6-luna");
    expect(res.modelUsed).toBe("gpt-6-luna");
    expect(res.attempts).toBe(1);
  });

  it("falls back to secondary model after primary retries exhaust", async () => {
    const adapter = new exMod.LiteLlmSidecarAdapter("http://localhost:4000");
    const res = await adapter.sendChat(
      "Query platform",
      {
        model: "claude-opus-5-5",
        fallbackModel: "claude-haiku-5-5",
        maxRetries: 1,
      },
      (model, _attempt) => {
        if (model === "claude-opus-5-5") {
          return { success: false }; // fail primary
        }
        return { success: true, reply: "Haiku ready" };
      },
    );

    expect(res.modelUsed).toBe("claude-haiku-5-5");
    expect(res.reply).toBe("Haiku ready");
    expect(res.attempts).toBe(3); // 2 primary attempts + 1 fallback
  });
});
