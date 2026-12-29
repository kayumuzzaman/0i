/**
 * Exercise 27.3: build a response-distillation set you would trust.
 *
 * A teacher model labelled some Kestrel tickets. Its replies become the
 * student's training targets, so each one has to pass five checks, in this
 * order, and the first that fails is the reason it is dropped:
 *
 * 1. `"held-out"`: the ticket is not in the `train` split.
 * 2. `"format"`: the reply is not a bare JSON object (a code fence or a
 *    sentence around it counts as not bare).
 * 3. `"labels"`: the keys are not exactly category, priority and route, or a
 *    value is not one of the allowed ones.
 * 4. `"disagrees"`: the ticket has gold labels and the reply's labels differ.
 * 5. `"duplicate"`: a ticket with the same text (after trimming, lower-casing
 *    and collapsing whitespace in `subject + "\n" + body`) was already kept.
 *
 * A kept reply becomes one record in TRL's conversational prompt-completion
 * format. The reply text is kept exactly as the teacher wrote it.
 */

export const SYSTEM =
  "You triage Kestrel support tickets. Reply with one JSON object with the " +
  "keys category, priority and route, and nothing else.";

export type Labels = { category: string; priority: string; route: string };
export interface Ticket {
  id: string;
  split: string;
  subject: string;
  body: string;
  labels?: Labels;
}
export interface Reply {
  ticketId: string;
  text: string;
}
export type Message = { role: string; content: string };
export interface DistillationSet {
  kept: { prompt: Message[]; completion: Message[] }[];
  dropped: { id: string; reason: string }[];
}

export const ALLOWED: Record<keyof Labels, string[]> = {
  category: ["bug", "feature_request", "how_to", "billing", "security"],
  priority: ["P1", "P2", "P3"],
  route: ["engineering", "product", "support", "finance", "security"],
};
export const KEYS = Object.keys(ALLOWED) as (keyof Labels)[];

export function userMessage(ticket: Ticket): string {
  return `Subject: ${ticket.subject}\n\n${ticket.body}`;
}

/** The labels in a reply, or null and the reason ("format" or "labels"). */
export function parseReply(text: string): [Labels | null, string] {
  // TODO: this accepts anything JSON.parse can read somewhere in the text.
  try {
    const value = JSON.parse(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
    ) as Labels;
    return [value, ""];
  } catch {
    return [null, "format"];
  }
}

export function buildDistillationSet(
  tickets: Ticket[],
  replies: Reply[],
): DistillationSet {
  // TODO: drop held-out tickets, replies that disagree with gold labels and
  // duplicates, and record each dropped reply with its reason.
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const result: DistillationSet = { kept: [], dropped: [] };
  for (const reply of replies) {
    const ticket = byId.get(reply.ticketId)!;
    const [labels, reason] = parseReply(reply.text);
    if (labels === null) {
      result.dropped.push({ id: ticket.id, reason });
      continue;
    }
    result.kept.push({
      prompt: [
        { role: "system", content: SYSTEM },
        { role: "user", content: userMessage(ticket) },
      ],
      completion: [{ role: "assistant", content: reply.text }],
    });
  }
  return result;
}
