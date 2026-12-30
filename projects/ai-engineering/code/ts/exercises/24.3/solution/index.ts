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
  status:
    | "completed"
    | "consent_required"
    | "budget_exceeded"
    | "invalid_amount";
  transactionId?: string;
  challenge?: string;
  error?: string;
}

export class AgentPaymentTool {
  public totalSpentCents = 0;
  private txCounter = 1;
  private readonly consentSecret: string;
  /** The open challenge of a payment that waits for consent, by recipient and amount. */
  private readonly waiting = new Map<string, string>();

  constructor(
    public maxUnattendedSpendCents: number = 500, // $5.00 limit
    public dailyBudgetCents: number = 5000, // $50.00 daily limit
    consentSecret?: string,
  ) {
    // Held by the approval service, never exposed to the calling agent.
    this.consentSecret = consentSecret ?? randomBytes(32).toString("hex");
  }

  /** The nonce makes each challenge new, so one consent pays once and the next payment can still get its own. */
  static challengeFor(
    recipient: string,
    amountCents: number,
    nonce: string,
  ): string {
    return `challenge_${recipient}_${amountCents}_${nonce}`;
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
    // A negative amount would lower the total spent, and so raise the budget.
    if (!Number.isSafeInteger(params.amountCents) || params.amountCents <= 0) {
      return {
        status: "invalid_amount",
        error:
          "InvalidAmount: The amount must be a positive whole number of cents.",
      };
    }

    if (this.totalSpentCents + params.amountCents > this.dailyBudgetCents) {
      return {
        status: "budget_exceeded",
        error: `DailyBudgetExceeded: Transaction of ${params.amountCents}c exceeds remaining budget.`,
      };
    }

    if (params.amountCents > this.maxUnattendedSpendCents) {
      const payment = JSON.stringify([params.recipient, params.amountCents]);
      const challenge =
        this.waiting.get(payment) ??
        AgentPaymentTool.challengeFor(
          params.recipient,
          params.amountCents,
          randomBytes(8).toString("hex"),
        );
      this.waiting.set(payment, challenge);
      const expected = this.consentToken(challenge);
      const supplied = params.consentToken ?? "";
      const matches =
        expected.length === supplied.length &&
        timingSafeEqual(
          Buffer.from(expected, "utf8"),
          Buffer.from(supplied, "utf8"),
        );
      if (!matches) {
        return {
          status: "consent_required",
          challenge,
          error:
            "UserConsentRequired: Amount exceeds unattended spending ceiling.",
        };
      }
      this.waiting.delete(payment); // used: the next payment gets a new challenge
    }

    this.totalSpentCents += params.amountCents;
    return {
      status: "completed",
      transactionId: `tx_${this.txCounter++}_${params.recipient}`,
    };
  }
}
