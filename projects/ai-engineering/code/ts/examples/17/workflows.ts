/**
 * Chapter 17: five workflow patterns over the Kestrel dataset (TypeScript track).
 *
 * Regions the chapter shows: model, chain, route, parallel, orchestrate, evaluate.
 * Your code owns the control flow in every pattern; the model fills in steps.
 * The model is a keyed recording: each reply is stored under the step that asks
 * for it and the record it is about, and a request nobody recorded is refused.
 * The incident, issue and route data are real rows from the shipped Kestrel
 * files. No network, key or model is involved.
 * Run: node --experimental-strip-types examples/17/workflows.ts (or pnpm exec tsx).
 */

import { readFileSync } from "node:fs";

const KESTREL = new URL("../../../shared/kestrel/", import.meta.url);
const lines = (file: string) =>
  readFileSync(new URL(file, KESTREL), "utf-8")
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.startsWith("#"));

function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells;
}

const [head, ...rest] = lines("incidents.csv");
const cols = csvCells(head);
const INCIDENTS = new Map(
  rest.map((l) => {
    const r = Object.fromEntries(csvCells(l).map((v, i) => [cols[i], v]));
    return [r.id, r];
  }),
);
const ISSUES = new Map(
  lines("issues.jsonl").map((l) => {
    const d = JSON.parse(l) as Record<string, string>;
    return [d.id, d];
  }),
);

// #region model
/** A recording keyed by step and subject. Unrecorded requests fail closed. */
export class KeyedModel {
  calls = 0;
  private readonly replies: Record<string, string>;
  constructor(replies: Record<string, string>) {
    this.replies = replies;
  }
  async ask(step: string, subject: string, prompt: string): Promise<string> {
    const key = `${step}:${subject}`;
    if (!(key in this.replies)) throw new Error(`unrecorded request ${key}`);
    if (!prompt.includes(subject))
      throw new Error(`the prompt for ${key} does not mention ${subject}`);
    this.calls += 1;
    return this.replies[key];
  }
}
// #endregion model

// EXAMPLE: every reply below was written by hand for this book.
const REPLIES: Record<string, string> = {
  "extract:KES-INCIDENT-008":
    '{"severity":"SEV2","tenant":"kestrel-commerce","symptom":"enables Pay again"}',
  "extract:KES-INCIDENT-004":
    '{"severity":"critical","tenant":"kestrel-platform","symptom":"still appears in the vector index"}',
  "plan:KES-INCIDENT-008":
    "Recover the session and block submit until the pending payment is reconciled.",
  "route:KES-ISSUE-005": '{"route":"finance","confidence":0.93}',
  "route:KES-ISSUE-004": '{"route":"security","confidence":0.97}',
  "route:KES-ISSUE-009": '{"route":"engineering","confidence":0.88}',
  "route:KES-ISSUE-006": '{"route":"support","confidence":0.55}',
  "impact:KES-INCIDENT-008":
    "Checkout customers saw a failure and could pay twice.",
  "cause:KES-INCIDENT-008":
    "A delayed response was shown as failure while the payment was still pending.",
  "next:KES-INCIDENT-008":
    "Block submit until reconciliation; recover open sessions.",
  "vote-1:KES-INCIDENT-009": "yes",
  "vote-2:KES-INCIDENT-009": "yes",
  "vote-3:KES-INCIDENT-009": "no",
  "vote-4:KES-INCIDENT-009": "yes",
  "vote-5:KES-INCIDENT-009": "yes",
  "vote-1:KES-INCIDENT-003": "yes",
  "vote-2:KES-INCIDENT-003": "no",
  "vote-3:KES-INCIDENT-003": "no",
  "vote-4:KES-INCIDENT-003": "yes",
  "vote-5:KES-INCIDENT-003": "no",
  "planner:KES-INCIDENT-004":
    '["incident KES-INCIDENT-004","owner KES-ISSUE-004","draft"]',
  "replanner:KES-INCIDENT-004": '["issue KES-ISSUE-004","draft"]',
  "draft:KES-INCIDENT-004":
    "Handoff: KES-INCIDENT-004 (SEV2, 70 min) is routed to security; tombstone every derived copy next.",
  "write-1:KES-INCIDENT-010":
    "Update 1: a Platform group opened a Commerce note. We are investigating.",
  "write-2:KES-INCIDENT-010":
    "Update 2 at 14:20 UTC: a Platform group opened a Commerce note; 710 requests affected. We are investigating.",
  "write-3:KES-INCIDENT-010":
    "Update 3 at 14:20 UTC: a Platform group opened a Commerce note; 710 requests affected. Next: require both tenant identity and a matching group.",
  "write-1:KES-INCIDENT-002":
    "Update 1 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
  "write-2:KES-INCIDENT-002":
    "Update 2 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
  "write-3:KES-INCIDENT-002":
    "Update 3 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
};

// #region chain
const SEVERITIES = ["SEV1", "SEV2", "SEV3"];
const TENANTS = ["kestrel-platform", "kestrel-commerce"];

/** The gate: code checks step 1's output before step 2 may use it. */
export function gate(
  extracted: Record<string, string>,
  source: string,
): string[] {
  const problems: string[] = [];
  if (!SEVERITIES.includes(extracted.severity))
    problems.push(
      `severity "${extracted.severity}" is not one of ${SEVERITIES.join(", ")}`,
    );
  if (!TENANTS.includes(extracted.tenant))
    problems.push(`unknown tenant "${extracted.tenant}"`);
  if (!source.includes(extracted.symptom))
    problems.push(
      `symptom "${extracted.symptom}" is not quoted from the source`,
    );
  return problems;
}

export async function incidentChain(
  model: KeyedModel,
  id: string,
): Promise<string> {
  const row = INCIDENTS.get(id);
  if (!row) throw new Error(`no incident ${id}`);
  const source = `${id}: ${row.summary}`;
  const extracted = JSON.parse(
    await model.ask(
      "extract",
      id,
      `Extract severity, tenant and symptom from:\n${source}`,
    ),
  );
  const problems = gate(extracted, row.summary);
  if (problems.length > 0)
    return `${id}: stopped at the gate: ${problems.join("; ")}`;
  const plan = await model.ask(
    "plan",
    id,
    `Plan the mitigation for ${id} (${extracted.severity}): ${extracted.symptom}`,
  );
  return `${id}: ${extracted.severity} ${extracted.tenant} -> ${plan}`;
}
// #endregion chain

// #region route
export async function routeIssue(
  model: KeyedModel,
  id: string,
  threshold: number,
) {
  const issue = ISSUES.get(id);
  if (!issue) throw new Error(`no issue ${id}`);
  const { route, confidence } = JSON.parse(
    await model.ask(
      "route",
      id,
      `Route ${id} to support, security, finance, product or engineering:\n${issue.body}`,
    ),
  ) as { route: string; confidence: number };
  const auto = confidence >= threshold;
  return {
    id,
    route: auto ? route : "human-triage",
    predicted: route,
    confidence,
    label: issue.route,
    auto,
  };
}
// #endregion route

// #region parallel
/** Sectioning: independent questions about one incident, asked at the same time. */
export async function sectioned(
  model: KeyedModel,
  id: string,
): Promise<string> {
  const row = INCIDENTS.get(id);
  const text = `${id}: ${row?.summary}`;
  const [impact, cause, next] = await Promise.all(
    ["impact", "cause", "next"].map((step) =>
      model.ask(step, id, `${step} for ${text}`),
    ),
  );
  return `Impact: ${impact} Cause: ${cause} Next: ${next}`;
}

/** Voting: the same question several times; act only on a clear majority. */
export async function vote(
  model: KeyedModel,
  id: string,
  samples: number,
  agreement: number,
) {
  const row = INCIDENTS.get(id);
  const answers = await Promise.all(
    Array.from({ length: samples }, (_, i) =>
      model.ask(
        `vote-${i + 1}`,
        id,
        `Is ${id} customer-facing? Answer yes or no.\n${row?.summary}`,
      ),
    ),
  );
  const counts = new Map<string, number>();
  for (const a of answers) counts.set(a, (counts.get(a) ?? 0) + 1);
  const [winner, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const share = n / samples;
  return { id, answers, winner, share, decided: share >= agreement };
}
// #endregion parallel

// #region orchestrate
type Worker = (arg: string) => string;
const WORKERS: Record<string, Worker> = {
  incident: (id) => {
    const r = INCIDENTS.get(id);
    if (!r) throw new Error(`no incident ${id}`);
    return `${r.id} ${r.severity}, ${r.duration_minutes} min, issue ${r.issue_id}`;
  },
  issue: (id) => {
    const r = ISSUES.get(id);
    if (!r) throw new Error(`no issue ${id}`);
    return `${r.id} routed to ${r.route}, status ${r.status}`;
  },
  owner: () => {
    throw new Error("the owner directory is unavailable"); // EXAMPLE: a dependency that is down
  },
};

/** The step check: "draft", or a worker that exists and one id for it. */
function isStep(step: string): boolean {
  const [name, arg, ...more] = step.split(" ");
  const known = Object.hasOwn(WORKERS, name) && Boolean(arg);
  return step === "draft" || (known && more.length === 0);
}

/** Planner-executor: run the plan step by step; on a failed step, ask for a new plan. */
export async function orchestrate(
  model: KeyedModel,
  goal: string,
  log: (s: string) => void,
  maxPlans = 2,
) {
  let plan: string[] = JSON.parse(
    await model.ask("planner", goal, `Plan the steps to hand off ${goal}`),
  );
  const facts: string[] = [];
  for (let attempt = 1; attempt <= maxPlans; attempt++) {
    log(`plan ${attempt}: ${plan.join(" | ")}`);
    let failed: string | null = null;
    const bad = plan.find((step) => !isStep(step));
    if (bad !== undefined) {
      failed = `"${bad}" does not name a worker and one id`;
      log(`  refused ${failed}`);
    }
    for (const step of failed ? [] : plan) {
      if (step === "draft") {
        return model.ask(
          "draft",
          goal,
          `Draft the handoff for ${goal} from:\n${facts.join("\n")}`,
        );
      }
      const [name, arg] = step.split(" ");
      try {
        facts.push(WORKERS[name](arg));
        log(`  ok   ${step} -> ${facts.at(-1)}`);
      } catch (err) {
        failed = `${step} failed: ${(err as Error).message}`;
        log(`  fail ${failed}`);
        break;
      }
    }
    if (failed === null || attempt === maxPlans) break;
    plan = JSON.parse(
      await model.ask(
        "replanner",
        goal,
        `For ${goal}, ${failed}. Known: ${facts.join("; ")}. New plan?`,
      ),
    );
  }
  return "stopped: no plan reached the draft step";
}
// #endregion orchestrate

// #region evaluate
/** A rubric you can check in code: a UTC time, the affected-request count, a next step. */
export function rubric(draft: string, affected: string): string[] {
  const missing: string[] = [];
  if (!/\d\d:\d\d UTC/.test(draft)) missing.push("a time in UTC");
  if (!draft.includes(affected))
    missing.push(`the ${affected} affected requests`);
  if (!draft.includes("Next:")) missing.push("a next step");
  return missing;
}

export async function refine(
  model: KeyedModel,
  id: string,
  maxIterations: number,
  log: (s: string) => void,
) {
  const affected = INCIDENTS.get(id)?.affected_requests ?? "";
  let best = { draft: "", missing: Number.POSITIVE_INFINITY };
  let feedback = "none yet";
  for (let i = 1; i <= maxIterations; i++) {
    const draft = await model.ask(
      `write-${i}`,
      id,
      `Write a customer update for ${id}. Feedback: ${feedback}`,
    );
    const missing = rubric(draft, affected);
    log(
      `  iteration ${i}: missing ${missing.length === 0 ? "nothing" : missing.join(", ")}`,
    );
    if (missing.length < best.missing)
      best = { draft, missing: missing.length };
    if (missing.length === 0) return { stop: "passed", iterations: i, draft };
    feedback = `add ${missing.join(", ")}`;
  }
  return {
    stop: "iteration cap",
    iterations: maxIterations,
    draft: best.draft,
  };
}
// #endregion evaluate

export async function main(): Promise<string[]> {
  const out: string[] = [];
  const log = (s: string) => out.push(s);
  const model = new KeyedModel(REPLIES);

  log("== 1. prompt chain with a gate");
  for (const id of ["KES-INCIDENT-008", "KES-INCIDENT-004"])
    log(await incidentChain(model, id));
  log(`model calls: ${model.calls}`);

  log("");
  const threshold = 0.8; // lower it to 0.5 and run again (see Try it)
  log(`== 2. routing with a confidence threshold of ${threshold}`);
  let agree = 0;
  let autoCount = 0;
  for (const id of [
    "KES-ISSUE-005",
    "KES-ISSUE-004",
    "KES-ISSUE-009",
    "KES-ISSUE-006",
  ]) {
    const r = await routeIssue(model, id, threshold);
    log(
      `${id} -> ${r.route.padEnd(12)} (predicted ${r.predicted} at ${r.confidence}; label ${r.label})`,
    );
    if (r.auto) {
      autoCount += 1;
      if (r.predicted === r.label) agree += 1;
    }
  }
  log(
    `routed automatically: ${autoCount} of 4, all correct: ${agree === autoCount}`,
  );

  log("");
  log("== 3. parallel: sectioning and voting");
  const before = model.calls;
  log(await sectioned(model, "KES-INCIDENT-008"));
  for (const id of ["KES-INCIDENT-009", "KES-INCIDENT-003"]) {
    const v = await vote(model, id, 5, 0.8);
    log(
      `${id}: votes ${v.answers.join(",")} -> ${v.winner} at ${v.share}; ${v.decided ? "act" : "ask a person"}`,
    );
  }
  log(`model calls for section 3: ${model.calls - before}`);

  log("");
  log("== 4. orchestrator and workers, with a replan");
  log(`result: ${await orchestrate(model, "KES-INCIDENT-004", log)}`);

  log("");
  log("== 5. evaluator-optimizer with an iteration cap of 3");
  for (const id of ["KES-INCIDENT-010", "KES-INCIDENT-002"]) {
    log(`${id}:`);
    const r = await refine(model, id, 3, log);
    log(`  stop: ${r.stop} after ${r.iterations}; kept: ${r.draft}`);
  }
  log(`model calls in total: ${model.calls}`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await main()) console.log(line);
}
