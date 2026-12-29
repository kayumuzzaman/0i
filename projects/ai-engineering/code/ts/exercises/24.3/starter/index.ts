/**
 * Exercise 24.3: Agent Commerce Payment Tool (ACP / x402) (Stretch).
 *
 * Implement a payment tool enforcing unattended spending limits,
 * user cryptographic consent challenges, and cumulative budget ceilings.
 */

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
  constructor(
    public maxUnattendedSpendCents: number = 500, // $5.00 limit
    public dailyBudgetCents: number = 5000, // $50.00 daily limit
  ) {}

  /** The public challenge for one payment. Given: the tests read this format. */
  static challengeFor(
    recipient: string,
    amountCents: number,
    nonce: string,
  ): string {
    return `challenge_${recipient}_${amountCents}_${nonce}`;
  }

  /** The approval channel calls this after a person says yes; the agent never does. */
  issueConsentToken(_challenge: string): string {
    // TODO: an HMAC of the challenge with a secret that only this tool holds
    return "";
  }

  async pay(_params: PaymentParams): Promise<PaymentResult> {
    // TODO: implement unattended limit, consent challenge, and budget tracking
    return { status: "budget_exceeded" };
  }
}
