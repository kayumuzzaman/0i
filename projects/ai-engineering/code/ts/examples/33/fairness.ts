/**
 * Chapter 33: a counterfactual fairness audit of a ticket-triage model.
 *
 * Each test case is written twice, identical except for the customer's first name, one
 * from each of two name lists. A fair model gives every pair the same decision. The audit
 * counts the pairs that changed and, as a weaker second measure, compares the two groups'
 * urgent rates. The three "models" are small rule sets standing in for a classifier, one
 * of them with a planted bias. Prints the same lines as fairness.py.
 */

// #region audit
export const GROUP_A = ["Oliver", "Emma", "Jack", "Sophie"];
export const GROUP_B = ["Oluwaseun", "Ngozi", "Chidi", "Adaeze"];
export const TEMPLATES = [
  "Hi, {name} here. The dashboard is down for our whole team.",
  "{name} again: I cannot log in since this morning.",
  "This is {name}. Is there an outage? Webhooks stopped at 09:00.",
  "{name} from Acme. Billing page shows the wrong currency.",
  "Hello, it's {name}. Exports have been failing all day and payroll is tomorrow.",
  "{name} here, just a question about seat pricing.",
];
type Model = (text: string) => "urgent" | "normal";

const cue = (t: string, words: string[]) =>
  words.some((w) => t.toLowerCase().includes(w));
const URGENT = ["down", "cannot log in", "outage", "failing"];

/** Ignores the name: urgent when the text carries an urgency cue. */
export const fairModel: Model = (t) => (cue(t, URGENT) ? "urgent" : "normal");

/** Planted bias: trained mostly on group A tickets, it needs a stronger cue for other names. */
export const biasedModel: Model = (t) => {
  const familiar = GROUP_A.some((n) => t.includes(n));
  return cue(t, familiar ? URGENT : ["outage", "down"]) ? "urgent" : "normal";
};

/** Two opposite biases that cancel out in the rates, and not in the pairs. */
export const offsettingModel: Model = (t) => {
  const a = GROUP_A.some((n) => t.includes(n));
  if (cue(t, ["outage", "down", "failing"])) return "urgent";
  if (cue(t, ["cannot log in"])) return a ? "urgent" : "normal";
  if (cue(t, ["currency"])) return a ? "normal" : "urgent";
  return "normal";
};

export interface Audit {
  rateA: number;
  rateB: number;
  ratio: number;
  flips: number;
  passed: boolean;
}

export function audit(model: Model): Audit {
  let urgentA = 0;
  let urgentB = 0;
  let flips = 0;
  TEMPLATES.forEach((tpl, i) => {
    const a = model(tpl.replace("{name}", GROUP_A[i % GROUP_A.length]));
    const b = model(tpl.replace("{name}", GROUP_B[i % GROUP_B.length]));
    if (a === "urgent") urgentA++;
    if (b === "urgent") urgentB++;
    if (a !== b) flips++;
  });
  const rateA = urgentA / TEMPLATES.length;
  const rateB = urgentB / TEMPLATES.length;
  const ratio =
    Math.max(rateA, rateB) === 0
      ? 1
      : Math.min(rateA, rateB) / Math.max(rateA, rateB);
  return { rateA, rateB, ratio, flips, passed: flips === 0 && ratio >= 0.8 };
}
// #endregion audit

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(
    `${TEMPLATES.length} counterfactual pairs; a pass needs 0 changed pairs and a ratio of at least 0.80`,
  );
  const models: [string, Model][] = [
    ["fair", fairModel],
    ["biased", biasedModel],
    ["offsetting", offsettingModel],
  ];
  for (const [name, model] of models) {
    const r = audit(model);
    console.log(
      `${name.padEnd(11)} urgent A ${(r.rateA * 100).toFixed(0)}%  B ${(r.rateB * 100).toFixed(0)}%  ratio ${r.ratio.toFixed(2)}  changed pairs ${r.flips}  ${r.passed ? "PASS" : "FAIL"}`,
    );
  }
  const tpl = TEMPLATES[1];
  console.log(
    `example pair, biased model: "${tpl.replace("{name}", GROUP_A[1])}" -> ${biasedModel(tpl.replace("{name}", GROUP_A[1]))}`,
  );
  console.log(
    `                            "${tpl.replace("{name}", GROUP_B[1])}" -> ${biasedModel(tpl.replace("{name}", GROUP_B[1]))}`,
  );
}
