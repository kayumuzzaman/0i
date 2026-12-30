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
    expect(res.challenge).toMatch(/^challenge_cloud_gpu_host_1500_/);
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
    const asked = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
    });
    const challenge = asked.challenge ?? "";

    const forged = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: `consent_approved_${challenge}`,
    });
    expect(forged.status).toBe("consent_required");
    // As many characters as a real token, but more bytes.
    const odd = await paymentTool.pay({
      amountCents: 1500,
      recipient: "cloud_gpu_host",
      consentToken: "é".repeat(paymentTool.issueConsentToken(challenge).length),
    });
    expect(odd.status).toBe("consent_required");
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

  it("asks again for a second payment of the same amount, and takes the new consent", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 5000, "test-secret");
    const payment = { amountCents: 600, recipient: "acme" };
    const tokens: string[] = [];
    for (let n = 1; n <= 2; n += 1) {
      const asked = await paymentTool.pay(payment);
      expect(asked.status).toBe("consent_required");
      tokens.push(paymentTool.issueConsentToken(asked.challenge ?? ""));
      const paid = await paymentTool.pay({
        ...payment,
        consentToken: tokens[n - 1],
      });
      expect(paid.status).toBe("completed");
      expect(paymentTool.totalSpentCents).toBe(600 * n);
    }
    expect(tokens[0]).not.toBe(tokens[1]);
  });

  it("refuses an amount that is not a positive whole number of cents", async () => {
    const paymentTool = new ex.AgentPaymentTool(500, 5000);
    for (const amountCents of [-100_000, 0, 1.5, Number.NaN]) {
      const res = await paymentTool.pay({ amountCents, recipient: "acme" });
      expect(res.status).toBe("invalid_amount");
    }
    expect(paymentTool.totalSpentCents).toBe(0);
  });
});
