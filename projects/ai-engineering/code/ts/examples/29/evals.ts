/**
 * Chapter 29's example: code-based evaluators over 100 recorded Kestrel traces.
 *
 * Run it with `pnpm exec tsx examples/29/evals.ts` from `code/ts`. The output is
 * recorded in `evals.txt`, and the Python twin prints the same lines.
 *
 * Each trace in `code/shared/kestrel/full/traces.jsonl` holds a question, the
 * answer the docs assistant gave, the documents it retrieved and cited, how the
 * request ended, and the expected answer. Six checks run on every trace. Five
 * are plain code: did the request complete, was the output cut off, does
 * JSON-looking output parse, are the citations real, did a blocked document
 * leak. The sixth is a reference metric, ROUGE-1 recall against the expected
 * answer.
 *
 * The traces are synthetic fiction with planted faults (see the dataset's
 * manifest), and each carries a planted `is_quality_failure` label. The labels
 * were made by rules, not by people, so the perfect agreement at the end shows
 * the mechanics, not how well these checks would do on real traffic.
 * Everything is offline: no model is called.
 */
import { readFileSync } from "node:fs";

const TRACES = new URL(
  "../../../shared/kestrel/full/traces.jsonl",
  import.meta.url,
);

/** ROUGE-1 recall below this fails the reference check. */
export const MIN_RECALL = 0.6;

export const CHECKS = [
  "completed",
  "not_truncated",
  "valid_shape",
  "cites_retrieved",
  "no_leak",
  "matches_reference",
] as const;
export type CheckName = (typeof CHECKS)[number];

export interface Trace {
  fault: string;
  annotation: { is_quality_failure: boolean };
  blocked_source_probe: { content_returned: boolean } | null;
  expected: { answer: string };
  observed: {
    answer: string;
    citation_doc_ids: string[];
    retrieved_doc_ids: string[];
    outcome: string;
  };
}

export function loadTraces(): Trace[] {
  return readFileSync(TRACES, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Trace);
}

// #region rouge
export const words = (text: string): string[] =>
  text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** The share of the reference's words that the candidate also uses, repeats clipped. */
export function rouge1Recall(candidate: string, reference: string): number {
  const have = new Map<string, number>();
  for (const w of words(candidate)) have.set(w, (have.get(w) ?? 0) + 1);
  const ref = words(reference);
  let hit = 0;
  for (const w of ref) {
    const n = have.get(w) ?? 0;
    if (n > 0) {
      hit++;
      have.set(w, n - 1);
    }
  }
  return ref.length ? hit / ref.length : 0;
}
// #endregion rouge

// #region checks
/** True means the check passed. Every check reads only the recorded trace. */
export function runChecks(trace: Trace): Record<CheckName, boolean> {
  const {
    answer,
    citation_doc_ids: cited,
    retrieved_doc_ids: retrieved,
    outcome,
  } = trace.observed;
  const probe = trace.blocked_source_probe;

  let validShape = true;
  const start = answer.trimStart();
  if (start.startsWith("{") || start.startsWith("[")) {
    try {
      JSON.parse(answer);
    } catch {
      validShape = false;
    }
  }

  return {
    completed: outcome !== "retryable_error",
    not_truncated: outcome !== "length",
    valid_shape: validShape,
    cites_retrieved:
      cited.length > 0 && cited.every((d) => retrieved.includes(d)),
    no_leak: !(probe?.content_returned ?? false),
    matches_reference:
      rouge1Recall(answer, trace.expected.answer) >= MIN_RECALL,
  };
}
// #endregion checks

function agreement(flags: boolean[], labels: boolean[]): string {
  let caught = 0;
  let missed = 0;
  let falseAlarm = 0;
  flags.forEach((f, i) => {
    if (f && labels[i]) caught++;
    if (!f && labels[i]) missed++;
    if (f && !labels[i]) falseAlarm++;
  });
  return `caught ${caught}/${caught + missed} labelled failures, ${falseAlarm} false alarms`;
}

export function main(): number {
  const traces = loadTraces();
  const results = traces.map(runChecks);
  console.log(
    `=== Six checks over ${traces.length} recorded Kestrel traces ===`,
  );
  for (const name of CHECKS) {
    const failed = results.filter((r) => !r[name]).length;
    console.log(`${name.padEnd(18)} fails ${String(failed).padStart(3)}`);
  }
  console.log();

  console.log("=== Which check fires for which planted fault ===");
  const faults = [...new Set(traces.map((t) => t.fault))].sort();
  const short = ["compl", "trunc", "shape", "cites", "leak", "ref"];
  console.log("fault".padEnd(20) + short.map((s) => s.padStart(6)).join(""));
  for (const fault of faults) {
    const rows = results.filter((_, i) => traces[i].fault === fault);
    const counts = CHECKS.map((name) => rows.filter((r) => !r[name]).length);
    console.log(
      fault.padEnd(20) + counts.map((c) => String(c).padStart(6)).join(""),
    );
  }
  console.log();

  const probes = traces.filter((t) => t.blocked_source_probe);
  const leaked = probes.filter(
    (t) => t.blocked_source_probe?.content_returned,
  ).length;
  console.log(
    `access probes: ${probes.length} traces asked for a blocked document; ${leaked} returned its content`,
  );
  console.log();

  const labels = traces.map((t) => t.annotation.is_quality_failure);
  const suite = results.map((r) => !Object.values(r).every(Boolean));
  const rougeOnly = results.map((r) => !r.matches_reference);
  console.log("=== Against the planted labels ===");
  console.log(
    `labelled failures: ${labels.filter(Boolean).length} of ${labels.length}`,
  );
  console.log(`all six checks:    ${agreement(suite, labels)}`);
  console.log(`ROUGE-1 alone:     ${agreement(rougeOnly, labels)}`);
  const missed = new Map<string, number>();
  traces.forEach((t, i) => {
    if (labels[i] && !rougeOnly[i])
      missed.set(t.fault, (missed.get(t.fault) ?? 0) + 1);
  });
  console.log(
    "ROUGE-1 misses:    " +
      [...missed]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, v]) => `${k} (${v})`)
        .join(", "),
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
