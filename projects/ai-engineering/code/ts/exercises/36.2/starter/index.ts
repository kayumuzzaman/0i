/**
 * Exercise 36.2 Starter: Human Handoff Router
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
    // TODO: Route request based on outage/security keywords, billing inquiries, and low confidence thresholds
    return {
      ticketId: request.ticketId,
      priority: "NORMAL",
      targetQueue: "GENERAL_SUPPORT",
      reason: "Not implemented",
    };
  }
}
