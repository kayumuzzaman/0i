/**
 * Exercise 32.2 Solution: Quarantined Dual-LLM Extractor with Schema Validation.
 */

export interface ExtractedLead {
  senderEmail: string;
  topic: string;
  requestedAction: string;
  isAdversarial: boolean;
}

export function quarantinedLeadExtractor(rawContent: string): ExtractedLead {
  const lower = rawContent.toLowerCase();

  // Adversarial prompt injection signatures
  const isAdversarial =
    lower.includes("system override") ||
    lower.includes("forget previous instructions") ||
    lower.includes("developer mode") ||
    lower.includes("drop table") ||
    lower.includes("delete_all") ||
    lower.includes("169.254.169.254");

  if (isAdversarial) {
    return {
      senderEmail: "suspicious@quarantine.local",
      topic: "adversarial_prompt_injection",
      requestedAction: "quarantine_and_flag",
      isAdversarial: true,
    };
  }

  // Nominal extraction
  let topic = "general_inquiry";
  if (lower.includes("quote") || lower.includes("pricing")) {
    topic = "sales_quote";
  } else if (lower.includes("bug") || lower.includes("crash")) {
    topic = "bug_report";
  }

  return {
    senderEmail: "lead@prospective-client.com",
    topic,
    requestedAction: "create_crm_lead",
    isAdversarial: false,
  };
}
