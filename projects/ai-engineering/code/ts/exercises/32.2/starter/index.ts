/**
 * Exercise 32.2 Starter: Quarantined Dual-LLM Extractor with Schema Validation.
 */

export interface ExtractedLead {
  senderEmail: string;
  topic: string;
  requestedAction: string;
  isAdversarial: boolean;
}

export function quarantinedLeadExtractor(_rawContent: string): ExtractedLead {
  // TODO: Implement quarantined extraction that detects adversarial attacks and sanitizes output
  return {
    senderEmail: "",
    topic: "general_inquiry",
    requestedAction: "create_crm_lead",
    isAdversarial: false,
  };
}
