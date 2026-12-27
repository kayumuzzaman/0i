/**
 * Chapter 27's response-distillation example: keep only the teacher replies worth copying.
 *
 * Response-based distillation trains a small student on a large teacher's
 * *replies*, not on its probabilities, which is the only kind of distillation
 * a hosted model allows. The replies are the training labels, so a bad reply
 * becomes a bad label. This example builds the training set from twelve
 * teacher replies and shows each filter doing its job.
 *
 * The twelve replies below are EXAMPLE data written by hand for this book:
 * they were not produced by a model. The tickets and their gold labels are the
 * book's own Kestrel tickets, read from
 * `code/shared/kestrel/full/tickets.jsonl`.
 *
 * Run it with `pnpm exec tsx examples/27/distil_set.ts`. The output is
 * recorded in `distil_set.txt`, and the Python twin prints the same lines.
 */

import { readFileSync } from "node:fs";

const TICKETS = new URL(
  "../../../shared/kestrel/full/tickets.jsonl",
  import.meta.url,
);

const SYSTEM =
  "You triage Kestrel support tickets. Reply with one JSON object with the " +
  "keys category, priority and route, and nothing else.";

type Labels = { category: string; priority: string; route: string };
type Ticket = {
  id: string;
  split: string;
  subject: string;
  body: string;
  labels: Labels;
};
type Message = { role: string; content: string };

/** EXAMPLE teacher replies, written by hand: [ticket id, the teacher's text]. */
const REPLIES: [string, string][] = [
  [
    "KES-TICKET-0001",
    '{"category":"bug","priority":"P2","route":"engineering"}',
  ],
  [
    "KES-TICKET-0002",
    '{"category":"bug","priority":"P2","route":"engineering"}',
  ],
  [
    "KES-TICKET-0181",
    '```json\n{"category":"bug","priority":"P2","route":"engineering"}\n```',
  ],
  [
    "KES-TICKET-0401",
    '{"category":"feature_request","priority":"P3","route":"product"}',
  ],
  [
    "KES-TICKET-0621",
    '{"category":"feature_request","priority":"P1","route":"product"}',
  ],
  [
    "KES-TICKET-0821",
    'This is a how-to question. {"category":"how_to","priority":"P3","route":"support"}',
  ],
  [
    "KES-TICKET-1041",
    '{"category":"how_to","priority":"P3","route":"support"}',
  ],
  [
    "KES-TICKET-1201",
    '{"category":"billing","priority":"urgent","route":"finance"}',
  ],
  [
    "KES-TICKET-1381",
    '{"category":"billing","priority":"P2","route":"finance"}',
  ],
  [
    "KES-TICKET-1621",
    '{"category":"security","priority":"P1","route":"security"}',
  ],
  [
    "KES-TICKET-1841",
    '{"category":"security","priority":"P1","route":"security","reason":"tenant boundary"}',
  ],
  [
    "KES-TICKET-0081",
    '{"category":"bug","priority":"P2","route":"engineering"}',
  ],
];

// #region rules
const ALLOWED: Record<keyof Labels, Set<string>> = {
  category: new Set([
    "bug",
    "feature_request",
    "how_to",
    "billing",
    "security",
  ]),
  priority: new Set(["P1", "P2", "P3"]),
  route: new Set(["engineering", "product", "support", "finance", "security"]),
};
const KEYS = Object.keys(ALLOWED) as (keyof Labels)[];

/** The reply as labels, or null and the reason it cannot be a label. */
function parseReply(text: string): [Labels | null, string] {
  if (!(text.startsWith("{") && text.endsWith("}"))) {
    return [null, "not a bare JSON object"];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [null, "not valid JSON"];
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return [null, "not a bare JSON object"];
  }
  const value = parsed as Record<string, unknown>;
  const keys = Object.keys(value);
  if (keys.length !== KEYS.length || !KEYS.every((k) => k in value)) {
    return [null, "wrong keys"];
  }
  for (const key of KEYS) {
    if (!ALLOWED[key].has(value[key] as string)) {
      return [null, `${key} ${String(value[key])} is not allowed`];
    }
  }
  const [category, priority, route] = KEYS.map((k) => value[k] as string);
  return [{ category: category!, priority: priority!, route: route! }, ""];
}

/** Two tickets are duplicates when their text matches after normalising. */
function userKey(ticket: Ticket): string {
  return `${ticket.subject}\n${ticket.body}`
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}
// #endregion rules

function loadTickets(): Map<string, Ticket> {
  const rows = new Map<string, Ticket>();
  for (const line of readFileSync(TICKETS, "utf8").split("\n")) {
    if (line.trim() && !line.startsWith("#")) {
      const row = JSON.parse(line) as Ticket;
      rows.set(row.id, row);
    }
  }
  return rows;
}

function main(): void {
  const tickets = loadTickets();
  const kept: { prompt: Message[]; completion: Message[] }[] = [];
  const seen = new Set<string>();
  let agreed = 0;
  let formatted = 0;

  console.log("Teacher replies, one decision each");
  // #region filter
  for (const [ticketId, reply] of REPLIES) {
    const ticket = tickets.get(ticketId)!;
    let [labels, why] = parseReply(reply);
    if (ticket.split !== "train") {
      why = `ticket is in the ${ticket.split} split`;
    } else if (labels !== null) {
      formatted++;
      const gold = ticket.labels;
      const wrong = KEYS.filter((k) => labels![k] !== gold[k]);
      if (wrong.length === 0) {
        agreed++;
        if (seen.has(userKey(ticket))) why = "duplicate of a kept ticket";
      } else {
        why = `disagrees with the gold ${wrong.join(", ")}`;
      }
    }
    if (why) {
      console.log(`  ${ticketId}  drop  ${why}`);
      continue;
    }
    seen.add(userKey(ticket));
    kept.push({
      prompt: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: `Subject: ${ticket.subject}\n\n${ticket.body}`,
        },
      ],
      completion: [{ role: "assistant", content: reply }],
    });
    console.log(`  ${ticketId}  keep`);
  }
  // #endregion filter

  console.log();
  console.log(`Kept ${kept.length} of ${REPLIES.length} replies.`);
  console.log(
    `The teacher agreed with the gold labels on ${agreed} of the ${formatted} train replies it formatted correctly.`,
  );
  console.log(
    "One kept record, in TRL's conversational prompt-completion format:",
  );
  const record = kept[0]!;
  console.log(`  prompt: ${record.prompt.length} messages (system, user)`);
  console.log(`  completion: ${JSON.stringify(record.completion)}`);
}

main();
