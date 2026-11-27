/**
 * Exercise 36.2 Solution: Human Handoff Router
 */

export interface HandoffRequest {
  ticketId: string;
  userMessage: string;
  confidenceScore: number;
}

export type Priority = "URGENT" | "HIGH" | "MEDIUM" | "NORMAL";
export type TargetQueue =
  | "INCIDENT_RESPONSE"
  | "BILLING_OPERATIONS"
  | "TIER_2_TECHNICAL"
  | "GENERAL_SUPPORT";

export interface HandoffRoutingResult {
  ticketId: string;
  priority: Priority;
  targetQueue: TargetQueue;
  reason: string;
}

export class HumanHandoffRouter {
  route(request: HandoffRequest): HandoffRoutingResult {
    const text = request.userMessage.toLowerCase();

    if (/\b(outage|sev1|breach|data leak|security)\b/i.test(text)) {
      return {
        ticketId: request.ticketId,
        priority: "URGENT",
        targetQueue: "INCIDENT_RESPONSE",
        reason: "Detected critical security or outage indicator.",
      };
    }

    if (/\b(refund|invoice|charge|billing|cancel subscription)\b/i.test(text)) {
      return {
        ticketId: request.ticketId,
        priority: "MEDIUM",
        targetQueue: "BILLING_OPERATIONS",
        reason: "Detected commercial or billing inquiry.",
      };
    }

    if (request.confidenceScore < 0.5) {
      return {
        ticketId: request.ticketId,
        priority: "HIGH",
        targetQueue: "TIER_2_TECHNICAL",
        reason: `Model confidence (${request.confidenceScore.toFixed(2)}) is critically low.`,
      };
    }

    return {
      ticketId: request.ticketId,
      priority: "NORMAL",
      targetQueue: "GENERAL_SUPPORT",
      reason: "Standard assistance handoff.",
    };
  }
}
