import { describe, expect, it } from "vitest";
import { handover, type Turn } from "./handover.ts";

// Offline: no model, no provider, no key.
const turn = (
  userQuery: string,
  confidence: number,
  frustrated = false,
): Turn => ({
  userQuery,
  confidence,
  frustrated,
});

describe("Appendix F · handover drill", () => {
  it("escalates when the user asks for a human", () => {
    expect(handover([], turn("Let me talk to a human please", 0.9))).toEqual({
      escalate: true,
      reason: "user_requested",
    });
  });

  it("escalates on frustration before checking confidence", () => {
    expect(handover([], turn("This is wrong", 0.9, true))).toEqual({
      escalate: true,
      reason: "frustration",
    });
  });

  it("escalates on two recent low-confidence turns", () => {
    const history = [turn("maybe", 0.4), turn("not sure", 0.5)];
    expect(handover(history, turn("thanks", 0.9))).toEqual({
      escalate: true,
      reason: "low_confidence",
    });
  });

  it("stays with the agent otherwise", () => {
    expect(handover([turn("old", 0.1)], turn("hello", 0.9))).toEqual({
      escalate: false,
    });
  });
});
