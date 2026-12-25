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

  it("escalates on two low-confidence turns in a row, the current one included", () => {
    expect(handover([turn("maybe", 0.4)], turn("not sure", 0.5))).toEqual({
      escalate: true,
      reason: "low_confidence",
    });
    // A sure answer now ends the row.
    const history = [turn("maybe", 0.4), turn("not sure", 0.5)];
    expect(handover(history, turn("thanks", 0.9))).toEqual({ escalate: false });
    // One low turn is not two.
    expect(handover([], turn("maybe", 0.4))).toEqual({ escalate: false });
  });

  it("stays with the agent otherwise", () => {
    expect(handover([turn("old", 0.1)], turn("hello", 0.9))).toEqual({
      escalate: false,
    });
  });

  it("matches requests for a person, not words that contain 'agent'", () => {
    for (const query of [
      "Can I talk to a person?",
      "I want to speak to an agent",
      "Please transfer me to a representative",
      "I need a real human",
      "agent, please",
      "Let me talk to someone",
    ]) {
      expect(handover([], turn(query, 0.9)).reason, query).toBe(
        "user_requested",
      );
    }
    for (const query of [
      "The agent crashed again",
      "Our user agent string is wrong",
      "Is this agentic workflow safe?",
      "The operator pattern restarts the pod",
      "How many people attend in person?",
      "Humanize the error message",
    ]) {
      expect(handover([], turn(query, 0.9)).escalate, query).toBe(false);
    }
  });
});
