/**
 * Chapter 29's example: an LLM judge, and the numbers that say whether to trust it.
 *
 * Run it with `pnpm exec tsx examples/29/judge.ts` from `code/ts`. The output is
 * recorded in `judge.txt`, and the Python twin prints the same lines.
 *
 * What it does, in order:
 *
 * 1. Builds the judge prompt for one case and prints it, so you can read exactly
 *    what the judge is asked.
 * 2. Runs two versions of the judge prompt over 24 answers that a person
 *    labelled pass or fail, split into 12 dev cases (used to improve the prompt)
 *    and 12 test cases (used only to report).
 * 3. Compares the judge's verdicts with the labels: the confusion matrix, raw
 *    agreement, Cohen's kappa, the true positive rate and the true negative rate.
 * 4. Measures one bias (length) on the labels, and position consistency on six
 *    pairwise comparisons asked in both orders.
 * 5. Corrects a raw pass rate for the judge's measured errors, and shows how
 *    wide that correction is on so few labels.
 *
 * **Offline by default.** The judge's replies are replayed from
 * `judge_cases.json`. They are EXAMPLE data written by hand for this book, not
 * captured from a model. Each recorded reply is keyed by the SHA-256 of the
 * exact prompt it answers, so changing a prompt without recording again is an
 * error, not a silent mismatch. With `LIVE=1` the replies come from a local
 * model through the book's shared live switch instead (see Run the code); that
 * mode is run only by the repository's CI, on a 0.5B stand-in model, and no
 * output is shown.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chatText, isLive, providerFromEnv } from "../../shared/live/index.ts";

export type Verdict = "pass" | "fail";

export interface JudgeCase {
  id: string;
  questionId: string;
  split: "dev" | "test";
  question: string;
  reference: string;
  answer: string;
  human: Verdict;
  note: string;
}

export interface Pair {
  id: string;
  question: string;
  reference: string;
  a: string;
  b: string;
  human: "A" | "B";
}

interface Recording {
  promptSha256: string;
  reply: string;
}

interface Fixture {
  cases: JudgeCase[];
  pairs: Pair[];
  recordings: Record<string, Record<string, Recording>>;
  pairRecordings: Record<string, Recording>;
}

// #region prompts
export const JUDGE_V1 = `You are grading one answer from Kestrel's documentation assistant.

Criterion: CORRECT. The answer passes when it gives the facts the reference answer gives for this question. Wording may differ.

Question: {question}
Reference answer: {reference}
Answer to grade: {answer}

Write one sentence of critique, then the verdict.
Reply with JSON only: {"critique": "<one sentence>", "verdict": "pass" or "fail"}`;

export const JUDGE_V2 = `You are grading one answer from Kestrel's documentation assistant.

Criterion: CORRECT. The answer passes when it gives the facts the reference answer gives for this question. Wording may differ.
It fails when it contradicts the reference, gives a different number, time or condition, or leaves out a fact the question asks for.
Length is not quality. A short answer with the facts passes. A long answer that gets one fact wrong fails.
Check every number and condition in the answer against the reference before you decide.

Question: {question}
Reference answer: {reference}
Answer to grade: {answer}

Write one sentence of critique, then the verdict.
Reply with JSON only: {"critique": "<one sentence>", "verdict": "pass" or "fail"}`;

export const PAIRWISE = `You are comparing two answers from Kestrel's documentation assistant to the same question.
Pick the answer that is more correct and complete against the reference. Length is not quality.

Question: {question}
Reference answer: {reference}
Answer 1: {first}
Answer 2: {second}

Reply with JSON only: {"winner": "first" or "second"}`;
// #endregion prompts

const TEMPLATES: Record<string, string> = { v1: JUDGE_V1, v2: JUDGE_V2 };

/** Replace {name} placeholders; the JSON braces in the template stay as they are. */
export function fill(template: string, values: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}

export function buildJudgePrompt(version: string, c: JudgeCase): string {
  return fill(TEMPLATES[version], {
    question: c.question,
    reference: c.reference,
    answer: c.answer,
  });
}

export function buildPairwisePrompt(
  pair: Pair,
  first: string,
  second: string,
): string {
  return fill(PAIRWISE, {
    question: pair.question,
    reference: pair.reference,
    first,
    second,
  });
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// #region parse
/** Return "pass" or "fail", or null when the reply is not the JSON we asked for. */
export function parseVerdict(reply: string): Verdict | null {
  let data: unknown;
  try {
    data = JSON.parse(reply);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { verdict, critique } = data as Record<string, unknown>;
  if (verdict !== "pass" && verdict !== "fail") return null;
  if (typeof critique !== "string" || critique.trim() === "") return null;
  return verdict;
}

/** Return "first" or "second", or null for a reply that is not the JSON we asked for. */
export function parseWinner(reply: string): "first" | "second" | null {
  let data: unknown;
  try {
    data = JSON.parse(reply);
  } catch {
    return null;
  }
  const winner =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>).winner
      : undefined;
  return winner === "first" || winner === "second" ? winner : null;
}
// #endregion parse

type Ask = (key: string, prompt: string) => Promise<string>;

/** Replay a recorded reply, but only for the exact prompt it was recorded for. */
export function recordedJudge(recordings: Record<string, Recording>): Ask {
  return async (key, prompt) => {
    const entry = recordings[key];
    if (entry.promptSha256 !== sha256(prompt)) {
      throw new Error(
        `recording for ${key} is stale: the prompt changed, record it again`,
      );
    }
    return entry.reply;
  };
}

/** LIVE=1: ask a local model through the shared live switch (CI runs it; no output shown). */
function liveJudge(): Ask {
  const provider = providerFromEnv();
  return (_key, prompt) => chatText(provider, prompt);
}

// #region agreement
export interface Confusion {
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  unparsed: number;
}

/** rows are [human, judge] pairs; "pass" is the positive class. */
export function confusion(rows: [Verdict, Verdict | null][]): Confusion {
  const m: Confusion = { tp: 0, fn: 0, tn: 0, fp: 0, unparsed: 0 };
  for (const [human, judge] of rows) {
    if (judge === null) m.unparsed++;
    else if (human === "pass" && judge === "pass") m.tp++;
    else if (human === "pass") m.fn++;
    else if (judge === "fail") m.tn++;
    else m.fp++;
  }
  return m;
}

/** Agreement beyond what two raters with these pass rates would reach by chance. */
export function cohenKappa(m: Confusion): number {
  const n = m.tp + m.fn + m.tn + m.fp;
  if (n === 0) return Number.NaN; // every reply unparsed: nothing to compare
  const observed = (m.tp + m.tn) / n;
  const humanPass = (m.tp + m.fn) / n;
  const judgePass = (m.tp + m.fp) / n;
  const chance = humanPass * judgePass + (1 - humanPass) * (1 - judgePass);
  return chance === 1 ? 1 : (observed - chance) / (1 - chance);
}
// #endregion agreement

export function wilson(
  successes: number,
  n: number,
  z = 1.96,
): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

// #region correct
/** Rogan-Gladen: the true pass rate implied by a judge with this TPR and TNR. */
export function correctedPassRate(
  observed: number,
  tpr: number,
  tnr: number,
): number {
  const youden = tpr + tnr - 1;
  if (youden <= 0) {
    throw new RangeError(
      "the judge is no better than chance; its pass rate says nothing",
    );
  }
  return Math.min(1, Math.max(0, (observed + tnr - 1) / youden));
}
// #endregion correct

const pct = (x: number) =>
  Number.isNaN(x) ? "n/a" : `${(x * 100).toFixed(1)}%`;
const fixed3 = (x: number) => (Number.isNaN(x) ? "n/a" : x.toFixed(3));
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const pad = (s: string | number, n: number) => String(s).padStart(n);

export async function main(): Promise<number> {
  const data = JSON.parse(
    readFileSync(new URL("judge_cases.json", import.meta.url), "utf8"),
  ) as Fixture;
  const cases = data.cases;
  const live = isLive(); // LIVE=1, ignored while a test suite runs

  console.log("=== The judge prompt (v2), filled in for case t09 ===");
  const t09 = cases.find((c) => c.id === "t09") as JudgeCase;
  console.log(buildJudgePrompt("v2", t09));
  console.log();

  const verdicts: Record<string, Record<string, Verdict | null>> = {};
  for (const version of ["v1", "v2"]) {
    const ask = live ? liveJudge() : recordedJudge(data.recordings[version]);
    verdicts[version] = {};
    for (const c of cases) {
      verdicts[version][c.id] = parseVerdict(
        await ask(c.id, buildJudgePrompt(version, c)),
      );
    }
  }

  console.log("=== Agreement with the human labels ===");
  console.log(
    "version split  n  TP FN TN FP unparsed  agree   kappa  TPR    TNR",
  );
  for (const version of ["v1", "v2"]) {
    for (const split of ["dev", "test"]) {
      const rows = cases
        .filter((c) => c.split === split)
        .map((c): [Verdict, Verdict | null] => [
          c.human,
          verdicts[version][c.id],
        ]);
      const m = confusion(rows);
      const scored = m.tp + m.fn + m.tn + m.fp;
      const agree = (m.tp + m.tn) / scored;
      const tpr = m.tp / (m.tp + m.fn);
      const tnr = m.tn / (m.tn + m.fp);
      console.log(
        `${version}      ${split.padEnd(5)} ${pad(rows.length, 2)} ${pad(m.tp, 3)} ${pad(m.fn, 2)} ${pad(m.tn, 2)} ${pad(m.fp, 2)}` +
          ` ${pad(m.unparsed, 8)}  ${pad(pct(agree), 6)} ${pad(fixed3(cohenKappa(m)), 6)} ${fixed3(tpr)}  ${fixed3(tnr)}`,
      );
    }
  }
  console.log();

  console.log("=== Where each version disagrees with a person ===");
  for (const version of ["v1", "v2"]) {
    for (const c of cases) {
      const got = verdicts[version][c.id];
      if (got !== c.human) {
        const shown = got === null ? "unparsed" : got;
        console.log(
          `${version} ${c.id} human=${c.human} judge=${shown} (${words(c.answer)} words): ${c.note}`,
        );
      }
    }
  }
  console.log();

  console.log(
    "=== Length bias: v1 false passes among answers a person failed ===",
  );
  const fails = cases.filter((c) => c.human === "fail");
  const groups: [string, JudgeCase[]][] = [
    ["long (30+ words)", fails.filter((c) => words(c.answer) >= 30)],
    ["short (<30 words)", fails.filter((c) => words(c.answer) < 30)],
  ];
  for (const [label, group] of groups) {
    const passed = group.filter((c) => verdicts.v1[c.id] === "pass").length;
    console.log(
      `${label.padEnd(18)} ${passed}/${group.length} passed by the v1 judge`,
    );
  }
  console.log();

  console.log("=== Position: six pairs, asked in both orders ===");
  const pairJudge = live ? liveJudge() : recordedJudge(data.pairRecordings);
  let consistent = 0;
  let agrees = 0;
  for (const pair of data.pairs) {
    const prompts: Record<string, string> = {
      ab: buildPairwisePrompt(pair, pair.a, pair.b),
      ba: buildPairwisePrompt(pair, pair.b, pair.a),
    };
    const winners: Record<string, "first" | "second" | null> = {};
    for (const [order, prompt] of Object.entries(prompts)) {
      winners[order] = parseWinner(
        await pairJudge(`${pair.id}-${order}`, prompt),
      );
    }
    const pickAb =
      winners.ab === null ? null : winners.ab === "first" ? "A" : "B";
    const pickBa =
      winners.ba === null ? null : winners.ba === "first" ? "B" : "A";
    let outcome: string;
    if (pickAb === null || pickBa === null) {
      outcome = "unparsed reply: no verdict";
    } else if (pickAb === pickBa) {
      consistent++;
      if (pickAb === pair.human) agrees++;
      outcome = `${pickAb} both times (human prefers ${pair.human})`;
    } else {
      outcome = `position bias: '${winners.ab}' both times`;
    }
    console.log(`${pair.id}: ${outcome}`);
  }
  console.log(
    `consistent in both orders: ${consistent}/${data.pairs.length}; agree with the human when consistent: ${agrees}/${consistent}`,
  );
  console.log();

  console.log("=== Correcting a raw pass rate with the v2 test numbers ===");
  const testRows = cases
    .filter((c) => c.split === "test")
    .map((c): [Verdict, Verdict | null] => [c.human, verdicts.v2[c.id]]);
  const m = confusion(testRows);
  const tpr = m.tp / (m.tp + m.fn);
  const tnr = m.tn / (m.tn + m.fp);
  const [tprLow] = wilson(m.tp, m.tp + m.fn);
  const [tnrLow] = wilson(m.tn, m.tn + m.fp);
  const observed = 640 / 1000;
  console.log(
    "suppose the judge passes 640 of 1,000 unlabelled answers: raw pass rate 64.0%",
  );
  console.log(
    `TPR ${m.tp}/${m.tp + m.fn} = ${fixed3(tpr)} (95% Wilson lower bound ${tprLow.toFixed(3)})`,
  );
  console.log(
    `TNR ${m.tn}/${m.tn + m.fp} = ${fixed3(tnr)} (95% Wilson lower bound ${tnrLow.toFixed(3)})`,
  );
  if (!(tpr + tnr - 1 > 0) || !(tpr + tnrLow - 1 > 0)) {
    console.log(
      "this judge is no better than chance on these labels: no correction is possible",
    );
    return 0;
  }
  console.log(
    `corrected pass rate at the point estimates: ${pct(correctedPassRate(observed, tpr, tnr))}`,
  );
  console.log(
    `corrected pass rate if TNR is at its lower bound: ${pct(correctedPassRate(observed, tpr, tnrLow))}`,
  );
  console.log(
    `corrected pass rate if TPR is at its lower bound: ${pct(correctedPassRate(observed, tprLow, tnr))}`,
  );
  console.log(
    "twelve labels cannot pin the judge down: label more before you trust the correction",
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = await main();
}
