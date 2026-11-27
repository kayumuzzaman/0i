import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 24.3: Agent Commerce Payment Tool", () => {
  it("auto-approves payment below unattended limit", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 5000);
    const res = await paymentTool.pay({
      amountCents: 250, // $2.50
      recipient: "api_inference_provider",
    });

    expect(res.status).toBe("completed");
    expect(res.transactionId).toBeDefined();
    expect(paymentTool.totalSpentCents).toBe(250);
  });

  it("requires an out-of-band consent token above the limit", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 5000, "test-secret");
    const res = await paymentTool.pay({
      amountCents: 1500, // $15.00
      recipient: "cloud_gpu_host",
    });

    expect(res.status).toBe("consent_required");
    expect(res.challenge).toBe("challenge_cloud_gpu_host_1500");
    expect(paymentTool.totalSpentCents).toBe(0);

    // The trusted approval channel issues the token out of band.
    const token = paymentTool.issueConsentToken(res.challenge ?? "");
    const approvedRes = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: token,
    });

    expect(approvedRes.status).toBe("completed");
    expect(paymentTool.totalSpentCents).toBe(1500);
  });

  it("rejects forged and replayed consent tokens", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 5000, "test-secret");
    const challenge = ex.AgentPaymentTool.challengeFor("cloud_gpu_host", 1500);

    const forged = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: `consent_approved_${challenge}`,
    });
    expect(forged.status).toBe("consent_required");
    expect(paymentTool.totalSpentCents).toBe(0);

    const token = paymentTool.issueConsentToken(challenge);
    const first = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: token,
    });
    const replay = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: token,
    });
    expect(first.status).toBe("completed");
    expect(replay.status).toBe("consent_required");
    expect(paymentTool.totalSpentCents).toBe(1500);
  });

  it("rejects payments that exceed daily budget ceiling", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 1000);
    await paymentTool.pay({ amountCents: 400, recipient: "service_a" });
    await paymentTool.pay({ amountCents: 400, recipient: "service_b" });

    const overBudget = await paymentTool.pay({
      amountCents: 300,
      recipient: "service_c",
    });
    expect(overBudget.status).toBe("budget_exceeded");
    expect(overBudget.error).toContain("DailyBudgetExceeded");
  });
});
