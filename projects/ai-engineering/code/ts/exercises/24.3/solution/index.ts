/**
 * Exercise 24.3 Solution: agent commerce payment tool (stretch).
 *
 * Consent is granted out of band by a trusted approval channel: the token is an
 * HMAC over the challenge with a server-held secret. The agent sees the
 * challenge but never the secret, so it cannot mint its own consent.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface PaymentParams {
  amountCents: number;
  recipient: string;
  consentToken?: string;
}

export interface PaymentResult {
  status: "completed" | "consent_required" | "budget_exceeded";
  transactionId?: string;
  challenge?: string;
  error?: string;
}

export class AgentPaymentTool {
  public totalSpentCents = 0;
  private txCounter = 1;
  private readonly consentSecret: string;
  private readonly consumedConsents = new Set<string>();

  constructor(
    public maxUnattendedSpendCents: number = 500, // $5.00 limit
    public dailyBudgetCents: number = 5000, // $50.00 daily limit
    consentSecret?: string,
  ) {
    // Held by the approval service, never exposed to the calling agent.
    this.consentSecret = consentSecret ?? randomBytes(32).toString("hex");
  }

  static challengeFor(recipient: string, amountCents: number): string {
    return `challenge_${recipient}_${amountCents}`;
  }

  private consentToken(challenge: string): string {
    return createHmac("sha256", this.consentSecret)
      .update(challenge)
      .digest("hex");
  }

  /** Trusted out-of-band approval; call this from the user-facing channel. */
  issueConsentToken(challenge: string): string {
    return this.consentToken(challenge);
  }

  async pay(params: PaymentParams): Promise<PaymentResult> {
    if (this.totalSpentCents + params.amountCents > this.dailyBudgetCents) {
      return {
        status: "budget_exceeded",
        error: `DailyBudgetExceeded: Transaction of ${params.amountCents}c exceeds remaining budget.`,
      };
    }

    const challenge = AgentPaymentTool.challengeFor(
      params.recipient,
      params.amountCents,
    );

    if (params.amountCents > this.maxUnattendedSpendCents) {
      const expected = this.consentToken(challenge);
      const supplied = params.consentToken ?? "";
      const matches =
        expected.length === supplied.length &&
        timingSafeEqual(
          Buffer.from(expected, "utf8"),
          Buffer.from(supplied, "utf8"),
        );
      if (!matches || this.consumedConsents.has(supplied)) {
        return {
          status: "consent_required",
          challenge,
          error:
            "UserConsentRequired: Amount exceeds unattended spending ceiling.",
        };
      }
      this.consumedConsents.add(supplied);
    }

    this.totalSpentCents += params.amountCents;
    return {
      status: "completed",
      transactionId: `tx_${this.txCounter++}_${params.recipient}`,
    };
  }
}
