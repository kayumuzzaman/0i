import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 38.3: LiteLLM Sidecar Adapter", () => {
  it("successfully connects to primary model on initial try", async () => {
    const adapter = new exMod.LiteLlmSidecarAdapter("http://localhost:4000");
    const res = await adapter.sendChat("Hello world", { model: "gpt-4o" });
    expect(res.reply).toContain("gpt-4o");
    expect(res.modelUsed).toBe("gpt-4o");
    expect(res.attempts).toBe(1);
  });

  it("falls back to secondary model after primary retries exhaust", async () => {
    const adapter = new exMod.LiteLlmSidecarAdapter("http://localhost:4000");
    const res = await adapter.sendChat(
      "Query platform",
      {
        model: "claude-3-opus",
        fallbackModel: "claude-3-haiku",
        maxRetries: 1,
      },
      (model, _attempt) => {
        if (model === "claude-3-opus") {
          return { success: false }; // fail primary
        }
        return { success: true, reply: "Haiku ready" };
      },
    );

    expect(res.modelUsed).toBe("claude-3-haiku");
    expect(res.reply).toBe("Haiku ready");
    expect(res.attempts).toBe(3); // 2 primary attempts + 1 fallback
  });
});
