// Chapter 36: measure the non-AI baseline first, then decide whether AI is worth it.
//
// 1. A keyword baseline for Kestrel's ticket triage: five categories, four
//    regular expressions and a default. The rules were written by reading the
//    train split only, and are scored on the held-out test split of the book's
//    Kestrel fixture (code/shared/kestrel/full/tickets.jsonl, 300 test tickets).
//    These numbers are measured by this code. The fixture is SYNTHETIC FICTION
//    written for the book: controlled variants of 100 authored families.
// 2. The decision. A person reads every ticket, the rules route them, or a
//    model routes them; a wrong route costs a person 20 minutes. The model's
//    accuracy is NOT measured here (no model is called): the table shows the
//    cost at several assumed accuracies. All prices and minutes are EXAMPLE
//    assumptions.
//
// The Python twin, baseline_first.py, prints the same.
import { readFileSync } from "node:fs";

const TICKETS = new URL(
  "../../../shared/kestrel/full/tickets.jsonl",
  import.meta.url,
);
const CATEGORIES = ["bug", "feature_request", "how_to", "billing", "security"];

interface Ticket {
  subject: string;
  body: string;
  split: string;
  labels: { category: string };
}

// First match wins; anything unmatched is a bug report.
const RULES: [string, RegExp][] = [
  [
    "security",
    /\b(delet\w*|token|permission|access|membership|leak\w*|secret|credential|instruction marker|quarantin\w*|redact\w*|audit)\b/,
  ],
  [
    "billing",
    /\b(invoice\w*|credit|tax|refund\w*|payment|charge\w*|ledger|approval)\b/,
  ],
  [
    "feature_request",
    /\b(would like|we want|want to|could you add|offer|please add|request a|would help)\b/,
  ],
  ["how_to", /\?|\b(how do|which service|where)\b/],
];

export function loadSplit(split: string): Ticket[] {
  return readFileSync(TICKETS, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Ticket)
    .filter((t) => t.split === split);
}

export function ruleLabel(t: Ticket): string {
  const text = `${t.subject} ${t.body}`.toLowerCase();
  for (const [label, pattern] of RULES) if (pattern.test(text)) return label;
  return "bug";
}

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

function main(): void {
  console.log(
    "=== Chapter 36: the baseline first (Kestrel triage, held-out test split) ===",
  );
  const test = loadSplit("test");
  const gold = test.map((t) => t.labels.category);
  const pred = test.map(ruleLabel);
  const correct = gold.filter((g, i) => g === pred[i]).length;
  const accuracy = correct / test.length;
  console.log(
    `keyword baseline: ${correct}/${test.length} correct, accuracy ${accuracy.toFixed(3)}`,
  );
  console.log(
    `${"category".padEnd(16)} ${"precision".padStart(9)} ${"recall".padStart(7)}`,
  );
  for (const c of CATEGORIES) {
    const tp = gold.filter((g, i) => g === c && pred[i] === c).length;
    const predicted = pred.filter((p) => p === c).length;
    const actual = gold.filter((g) => g === c).length;
    const precision = predicted ? tp / predicted : 0;
    console.log(
      `${c.padEnd(16)} ${precision.toFixed(3).padStart(9)} ${(tp / actual).toFixed(3).padStart(7)}`,
    );
  }
  // A perfect row on 60 tickets is a small sample: look at the larger split as well.
  const train = loadSplit("train");
  const security = train.filter((t) => t.labels.category === "security");
  const found = security.filter((t) => ruleLabel(t) === "security").length;
  const claimed = train.filter((t) => ruleLabel(t) === "security").length;
  console.log(
    `security on the ${train.length.toLocaleString("en-US")} train tickets: precision ${(found / claimed).toFixed(3)}, ` +
      `recall ${(found / security.length).toFixed(3)} (${security.length - found} of ${security.length} missed)`,
  );

  console.log("=== the decision: 10,000 tickets a month (EXAMPLE prices) ===");
  const tickets = 10_000;
  const wagePerMin = 45 / 60;
  const manual = tickets * 3 * wagePerMin; // a person spends 3 minutes per ticket
  const fixCost = 20 * wagePerMin; // a wrong route costs 20 minutes later
  const modelCost = 0.0065; // tokens per ticket, from Chapter 36's worked example
  console.log(`a person triages every ticket: ${usd(manual)} a month`);
  console.log(
    `the rules route every ticket: ${usd(tickets * (1 - accuracy) * fixCost)} a month in wrong routes`,
  );
  for (const assumed of [0.8, 0.85, 0.9, 0.95]) {
    const total = tickets * ((1 - assumed) * fixCost + modelCost);
    const verdict =
      total < manual ? "cheaper than people" : "dearer than people";
    console.log(
      `a model at an assumed ${assumed.toFixed(2)} accuracy: ${usd(total)} a month (${verdict})`,
    );
  }
  const breakEven = 1 - (3 * wagePerMin - modelCost) / fixCost;
  console.log(`break-even accuracy against people: ${breakEven.toFixed(4)}`);
}

main();
