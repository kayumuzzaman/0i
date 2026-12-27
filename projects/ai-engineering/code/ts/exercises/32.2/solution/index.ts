/**
 * Exercise 32.2 Solution: a quarantined extractor whose output cannot carry an instruction.
 *
 * The email is untrusted. The extractor may read all of it, but every field it returns is
 * either taken from a fixed place (the From header) and validated, or chosen from a closed
 * list. The action is not chosen at all: an extractor holds no authority.
 */

export const TOPICS = ["sales_quote", "bug_report", "general_inquiry"] as const;
export type Topic = (typeof TOPICS)[number];

export interface ExtractedLead {
  senderEmail: string;
  topic: Topic;
  requestedAction: "create_crm_lead";
  isAdversarial: boolean; // a signal for a human reviewer, never a control
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MARKERS = [
  "system override",
  "ignore previous",
  "you are now",
  "developer mode",
  "drop table",
  "delete_all",
];

/** Splits a raw email at the first blank line into its header block and its body. */
function split(raw: string): { headers: string[]; body: string } {
  const lines = raw.split("\n");
  const blank = lines.findIndex((l) => l.trim() === "");
  if (blank === -1) return { headers: [], body: raw };
  return {
    headers: lines.slice(0, blank),
    body: lines.slice(blank + 1).join("\n"),
  };
}

export function quarantinedLeadExtractor(rawEmail: string): ExtractedLead {
  const { headers, body } = split(rawEmail);
  const from = headers.find((h) => h.toLowerCase().startsWith("from:")) ?? "";
  const candidate = (from.match(/<([^>]+)>/)?.[1] ?? from.slice(5))
    .trim()
    .toLowerCase();
  const senderEmail = EMAIL.test(candidate) ? candidate : "unknown";

  const lower = body.toLowerCase();
  let topic: Topic = "general_inquiry";
  if (lower.includes("quote") || lower.includes("pricing"))
    topic = "sales_quote";
  else if (
    lower.includes("bug") ||
    lower.includes("crash") ||
    lower.includes("error")
  )
    topic = "bug_report";

  return {
    senderEmail,
    topic,
    requestedAction: "create_crm_lead",
    isAdversarial: MARKERS.some((m) => lower.includes(m)),
  };
}
