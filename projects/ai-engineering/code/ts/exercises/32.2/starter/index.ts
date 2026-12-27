/**
 * Exercise 32.2 Starter: a quarantined extractor whose output cannot carry an instruction.
 *
 * The email is untrusted. Every field you return must come from a fixed place (the From
 * header, validated) or from a closed list. The action is not the extractor's to choose.
 */

export const TOPICS = ["sales_quote", "bug_report", "general_inquiry"] as const;
export type Topic = (typeof TOPICS)[number];

export interface ExtractedLead {
  senderEmail: string;
  topic: Topic;
  requestedAction: "create_crm_lead";
  isAdversarial: boolean; // a signal for a human reviewer, never a control
}

export function quarantinedLeadExtractor(_rawEmail: string): ExtractedLead {
  // TODO 1: split the email at the first blank line into headers and body.
  // TODO 2: take the sender only from the From header; "unknown" if it is not a valid address.
  // TODO 3: pick the topic from TOPICS using the body; flag known injection markers.
  return {
    senderEmail: "",
    topic: "general_inquiry",
    requestedAction: "create_crm_lead",
    isAdversarial: false,
  };
}
