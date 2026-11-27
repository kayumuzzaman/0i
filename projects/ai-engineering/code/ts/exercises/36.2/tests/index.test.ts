import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 36.2: Human Handoff Router", () => {
  it("routes urgent security incidents to INCIDENT_RESPONSE queue", () => {
    const router = new exMod.HumanHandoffRouter();
    const res = router.route({
      ticketId: "tk-9901",
      userMessage:
        "Production cluster reports potential data leak in customer bucket",
      confidenceScore: 0.9,
    });
    expect(res.priority).toBe("URGENT");
    expect(res.targetQueue).toBe("INCIDENT_RESPONSE");
  });

  it("routes billing questions to BILLING_OPERATIONS queue", () => {
    const router = new exMod.HumanHandoffRouter();
    const res = router.route({
      ticketId: "tk-9902",
      userMessage: "I need a refund for the extra charge on my last invoice",
      confidenceScore: 0.85,
    });
    expect(res.priority).toBe("MEDIUM");
    expect(res.targetQueue).toBe("BILLING_OPERATIONS");
  });

  it("routes low-confidence queries to TIER_2_TECHNICAL queue", () => {
    const router = new exMod.HumanHandoffRouter();
    const res = router.route({
      ticketId: "tk-9903",
      userMessage:
        "How do I configure MTLS between Istio gateways and external Envoy proxy?",
      confidenceScore: 0.42,
    });
    expect(res.priority).toBe("HIGH");
    expect(res.targetQueue).toBe("TIER_2_TECHNICAL");
  });
});
