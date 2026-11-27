/**
 * The labelled ticket set, read from the book's own Kestrel fixtures.
 *
 * The file lives at `code/shared/kestrel/full/tickets.jsonl`: 2,000 synthetic
 * tickets, each with a `split` of `train`, `validation` or `test`. The split
 * unit is the **family**, so no scenario family appears in two splits and a
 * ticket in the test split has no near-twin in the training split.
 *
 * ## The one rule about gold labels
 *
 * A ticket's gold labels (`category`, `priority`, `route`) live in
 * `ticket.labels`. **They must never reach the model input.** The only
 * projection of a ticket that this project sends to a model is
 * {@link ticketInput}, which returns exactly `subject` and `body` — the same
 * projection `tools/kestrel.py` uses, so the two cannot drift apart.
 *
 * The acceptance test `test_gold_labels_never_reach_the_model_input` proves
 * it: it walks every request body the service builds and fails if any gold
 * label value appears in it.
 */
import { readFileSync } from "node:fs";

/** The gold labels of one ticket. Never sent to a model. */
export type GoldLabels = {
  category: string;
  priority: string;
  route: string;
};

/** One labelled ticket, as the fixture holds it. */
export type LabelledTicket = {
  id: string;
  subject: string;
  body: string;
  familyId: string;
  split: "train" | "validation" | "test";
  labels: GoldLabels;
};

/**
 * The only shape of a ticket that reaches a model: the subject and the body.
 *
 * This is a copy of `tools/kestrel.py`'s `ticket_input()`, kept here so the
 * TypeScript track cannot drift from the Python track or from the tool that
 * generates the data. Nothing else — not the labels, not the split, not the
 * family id, not the cohort attributes — is ever part of a request.
 */
export function ticketInput(ticket: { subject: string; body: string }): {
  subject: string;
  body: string;
} {
  return { subject: ticket.subject, body: ticket.body };
}

const TICKETS_FILE = new URL(
  "../../../../shared/kestrel/full/tickets.jsonl",
  import.meta.url,
);

/**
 * Read the labelled tickets.
 *
 * The file's first line is a `#` comment naming the synthetic fiction; it is
 * skipped before anything is parsed. Every other line is one JSON object.
 */
export function loadTickets(): LabelledTicket[] {
  const source = readFileSync(TICKETS_FILE, "utf8");
  const tickets: LabelledTicket[] = [];
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      subject: string;
      body: string;
      family_id: string;
      split: "train" | "validation" | "test";
      labels: GoldLabels;
    };
    tickets.push({
      id: row.id,
      subject: row.subject,
      body: row.body,
      familyId: row.family_id,
      split: row.split,
      labels: row.labels,
    });
  }
  return tickets;
}

/**
 * The held-out split: the tickets of one split, in file order.
 *
 * "In file order" is what makes this deterministic: the same file gives the
 * same slice every run, in every language.
 */
export function splitTickets(
  tickets: readonly LabelledTicket[],
  split: "train" | "validation" | "test",
): LabelledTicket[] {
  return tickets.filter((ticket) => ticket.split === split);
}

/**
 * A deterministic, **scenario-balanced** slice of the held-out split: the
 * first ticket of every scenario family, in file order.
 *
 * ## Why one ticket per family and not the first N tickets
 *
 * The held-out split holds 300 tickets drawn from 15 scenario families, twenty
 * each, and the file groups a family together. So "the first 300 tickets" and
 * "the first 60 tickets" would both be all bugs. Taking **one ticket per
 * family** gives fifteen tickets — three per category — every one of them
 * from a different scenario.
 *
 * The slice is therefore:
 *
 * - **balanced**: three tickets per category, so every category's precision,
 *   recall and F1 are read off a non-empty row and column;
 * - **representative**: fifteen different scenarios, not fifteen paraphrases
 *   of three;
 * - **deterministic**: the first ticket of each family in file order, so the
 *   TypeScript and Python tracks score the same fifteen tickets and get the
 *   same numbers;
 * - **fast**: fifteen provider calls, not three hundred.
 *
 * The family is the split unit, so no family appears in two splits: a ticket
 * in this slice has no near-twin in the training split.
 */
export function heldOutSlice(
  tickets: readonly LabelledTicket[],
): LabelledTicket[] {
  const seen = new Set<string>();
  const slice: LabelledTicket[] = [];
  for (const ticket of splitTickets(tickets, "test")) {
    if (seen.has(ticket.familyId)) continue;
    seen.add(ticket.familyId);
    slice.push(ticket);
  }
  return slice;
}
