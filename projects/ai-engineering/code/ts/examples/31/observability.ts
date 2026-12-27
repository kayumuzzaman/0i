/**
 * Chapter 31's example: what traces can tell you, and what only evaluators can.
 *
 * Run it with `pnpm exec tsx examples/31/observability.ts` from `code/ts`. The
 * output is recorded in `observability.txt`, and the Python twin prints the
 * same lines.
 *
 * It reads the 100 recorded Kestrel traces
 * (`code/shared/kestrel/full/traces.jsonl`, synthetic, with planted faults)
 * and asks three questions an on-call engineer asks of a trace store:
 *
 * 1. **Where did each request go wrong?** The span statuses name a stage for
 *    some failures (a retrieval timeout, a generation cut off at its length
 *    limit). For the rest every span says ok, and only Chapter 29's code
 *    checks, attached to the trace as evaluation results, can name the cause.
 * 2. **What would an error-only sampler keep?** Keep every trace with a failed
 *    span and 10% of the rest, and count how many quality failures survive.
 * 3. **What does attaching evaluation results change?** Sample by evaluation
 *    result as well, and count again.
 *
 * Nothing here calls a model; the traces and their labels are the dataset's.
 */
import { createHash } from "node:crypto";
import { CHECKS, loadTraces, runChecks, type Trace } from "../29/evals.ts";

/** The pipeline's stages in the order a request passes through them. */
export const STAGES = ["authorization", "retrieval", "generation"];
const HEALTHY = new Set(["allow", "ok", "success"]);
const KEEP_HEALTHY_ONE_IN = 10;

type TraceWithSpans = Trace & {
  id: string;
  spans: { name: string; status: string }[];
};

// #region stage
/** The first stage, in pipeline order, whose span did not end healthy. */
export function failedStage(trace: TraceWithSpans): string | null {
  for (const stage of STAGES) {
    const span = trace.spans.find((s) => s.name === stage);
    if (span && !HEALTHY.has(span.status)) return `${stage} (${span.status})`;
  }
  return null;
}
// #endregion stage

export function firstFailedCheck(trace: Trace): string | null {
  const results = runChecks(trace);
  return CHECKS.find((name) => !results[name]) ?? null;
}

// #region sampling
/** A deterministic 1-in-N choice from the trace id, so every service keeps the same traces. */
export function headSample(traceId: string): boolean {
  return (
    Number.parseInt(
      createHash("sha256").update(traceId).digest("hex").slice(0, 8),
      16,
    ) %
      KEEP_HEALTHY_ONE_IN ===
    0
  );
}
// #endregion sampling

const tally = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};

export function main(): number {
  const traces = loadTraces() as TraceWithSpans[];
  console.log(
    `=== Where did it go wrong? ${traces.length} recorded traces ===`,
  );
  console.log(
    `${"planted fault".padEnd(20)} ${"traces".padStart(6)}  ${"failed span (first, in pipeline order)".padEnd(40)} first failed eval check`,
  );
  for (const fault of [...new Set(traces.map((t) => t.fault))].sort()) {
    const group = traces.filter((t) => t.fault === fault);
    const stages = [
      ...tally(
        group.map((t) => failedStage(t) ?? "none: every span ok"),
      ).keys(),
    ].join(", ");
    const checks = [
      ...tally(group.map((t) => firstFailedCheck(t) ?? "none")).keys(),
    ].join(", ");
    console.log(
      `${fault.padEnd(20)} ${String(group.length).padStart(6)}  ${stages.padEnd(40)} ${checks}`,
    );
  }
  console.log();

  const labels = traces.map((t) => t.annotation.is_quality_failure);
  const spanFlag = traces.map((t) => failedStage(t) !== null);
  const evalFlag = traces.map((t) => firstFailedCheck(t) !== null);
  const count = (xs: boolean[]) => xs.filter(Boolean).length;
  console.log("=== Spans alone versus spans plus evaluation results ===");
  console.log(`quality failures (planted labels): ${count(labels)}`);
  console.log(
    `visible from span statuses alone:  ${count(spanFlag.map((f, i) => f && labels[i]))}`,
  );
  console.log(
    `visible once checks are attached:  ${count(evalFlag.map((f, i) => f && labels[i]))}`,
  );
  console.log();

  console.log(
    `=== Sampling: keep failures, and 1 in ${KEEP_HEALTHY_ONE_IN} of the rest ===`,
  );
  const policies: [string, boolean[]][] = [
    ["keep failed spans", spanFlag],
    [
      "keep failed spans or failed checks",
      spanFlag.map((a, i) => a || evalFlag[i]),
    ],
  ];
  for (const [name, flag] of policies) {
    const kept = traces.filter((t, i) => flag[i] || headSample(t.id));
    const keptFailures = kept.filter(
      (t) => t.annotation.is_quality_failure,
    ).length;
    console.log(
      `${name.padEnd(36)} keeps ${String(kept.length).padStart(3)} of ${traces.length} traces, ${String(keptFailures).padStart(2)} of ${count(labels)} quality failures`,
    );
  }
  const lost = tally(
    traces
      .filter(
        (t, i) =>
          t.annotation.is_quality_failure && !spanFlag[i] && !headSample(t.id),
      )
      .map((t) => t.fault),
  );
  console.log(
    `lost by the error-only sampler: ${[...lost]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, v]) => `${k} (${v})`)
      .join(", ")}`,
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
