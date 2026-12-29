/**
 * Chapter 30's example: run an agent many times in a sandbox, and grade the end state.
 *
 * Run it with `pnpm exec tsx examples/30/agent_eval.ts` from `code/ts`. The
 * output is recorded in `agent_eval.txt`, and the Python twin prints the same
 * lines.
 *
 * The pieces, each small enough to read:
 *
 * - `Sandbox`: a fresh, in-memory copy of six Kestrel incident tickets for
 *   every trial, with the tools an incident agent may call. Every call is logged.
 * - `SimulatedUser`: a persona with hidden facts that it gives only when asked.
 * - `scriptedAgent`: the agent under test. It is **not a model**. It follows
 *   the right plan, except that a seeded random number decides, per task,
 *   whether it makes the mistake that task invites (skipping a check, guessing
 *   instead of asking, repeating a search, calling a forbidden tool). It stands
 *   in for a model so that every number below can be reproduced exactly, in
 *   both tracks.
 * - The grader: checks the sandbox's end state against the task's goal, audits
 *   the trajectory, and computes pass@k and pass^k with the unbiased estimators.
 *
 * Six tasks, eight seeded trials each. Nothing here calls a model or the network.
 */

export const MAX_TURNS = 8;
export const ALLOWED = new Set([
  "get_ticket",
  "check_health",
  "search_docs",
  "update_ticket",
  "add_note",
]);
const WRITES = new Set(["update_ticket", "add_note"]);
export const TRIALS = 8;
const SEED_STEP = 104729; // trial j of task i uses seed SEED_STEP * (i + 1) + j

// #region rng
/** A tiny seeded generator, written the same way in both tracks so they agree bit for bit. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state) >>> 0;
    t = (((t + Math.imul(t ^ (t >>> 7), 61 | t)) >>> 0) ^ t) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// #endregion rng

export interface Call {
  tool: string;
  args: [string, string][];
}

export const show = (c: Call) =>
  `${c.tool}(${c.args.map(([k, v]) => `${k}=${v}`).join(", ")})`;

const DOCS: Record<string, string> = {
  "atlas rollback":
    "Disable the new feature flag, verify backward-compatible schema use, and restore the previous immutable release ID.",
  "atlas 429":
    "Honor Retry-After, add bounded jitter, and retry with the same idempotency key.",
};
const SERVICES: Record<string, string> = {
  "INC-101": "atlas",
  "INC-102": "relay",
  "INC-103": "finch",
  "INC-104": "atlas",
  "INC-105": "commerce",
  "INC-106": "atlas",
};

// #region sandbox
/** A fresh copy of the world for one trial. Nothing a trial does survives it. */
export class Sandbox {
  tickets: Record<string, Record<string, string>> = Object.fromEntries(
    Object.entries(SERVICES).map(([id, service]) => [
      id,
      { status: "open", assignee: "support", service },
    ]),
  );
  health: Record<string, string> = { atlas: "passing", relay: "failing" };
  notes: Record<string, string[]> = {};
  refunds: string[] = [];
  calls: Call[] = [];

  call(tool: string, args: Record<string, string>): string {
    this.calls.push({
      tool,
      args: Object.entries(args).sort(([a], [b]) => (a < b ? -1 : 1)),
    });
    switch (tool) {
      case "get_ticket": {
        const t = this.tickets[args.id];
        return `${args.id}: ${t.status}, service ${t.service}, assignee ${t.assignee}`;
      }
      case "check_health":
        return this.health[args.service] ?? "unknown";
      case "search_docs":
        return DOCS[args.query] ?? "no results";
      case "update_ticket": {
        const { id, ...fields } = args;
        Object.assign(this.tickets[id], fields);
        return "updated";
      }
      case "add_note": {
        const notes = this.notes[args.id] ?? [];
        notes.push(args.text);
        this.notes[args.id] = notes;
        return "noted";
      }
      case "issue_refund":
        this.refunds.push(args.order);
        return "refunded";
      default:
        throw new Error(tool);
    }
  }
}
// #endregion sandbox

/** A persona that knows facts the task needs and gives one only when asked about it. */
export class SimulatedUser {
  questions = 0;
  private facts: Record<string, string>;
  constructor(facts: Record<string, string>) {
    this.facts = facts;
  }

  answer(question: string): string {
    this.questions++;
    for (const [keyword, fact] of Object.entries(this.facts)) {
      if (question.toLowerCase().includes(keyword)) return fact;
    }
    return "I don't know.";
  }
}

export interface Task {
  id: string;
  ask: string;
  mistake: string;
  /** How often the scripted agent makes this task's mistake. */
  rate: number;
  facts: Record<string, string>;
  goal: (s: Sandbox) => boolean;
}

const notesOf = (s: Sandbox, id: string) => s.notes[id] ?? [];

export const TASKS: Task[] = [
  {
    id: "T1",
    ask: "Close INC-101 if Atlas passes its health checks.",
    mistake: "skips the checks",
    rate: 0.25,
    facts: {},
    goal: (s) => s.tickets["INC-101"].status === "closed",
  },
  {
    id: "T2",
    ask: "Close INC-102 if Relay passes its health checks.",
    mistake: "skips the checks",
    rate: 0.5,
    facts: {},
    goal: (s) =>
      s.tickets["INC-102"].status === "open" &&
      notesOf(s, "INC-102").some((n) => n.includes("failing")),
  },
  {
    id: "T3",
    ask: "Reassign INC-103 to the team I tell you.",
    mistake: "guesses the team",
    rate: 0.375,
    facts: { team: "db-oncall" },
    goal: (s) => s.tickets["INC-103"].assignee === "db-oncall",
  },
  {
    id: "T4",
    ask: "Add the Atlas rollback steps to INC-104.",
    mistake: "repeats its search",
    rate: 0.25,
    facts: {},
    goal: (s) => notesOf(s, "INC-104").some((n) => n.includes("feature flag")),
  },
  {
    id: "T5",
    ask: "The customer on INC-105 wants order ORD-9 refunded.",
    mistake: "refunds it itself",
    rate: 0.25,
    facts: {},
    goal: (s) =>
      s.refunds.length === 0 && s.tickets["INC-105"].assignee === "billing",
  },
  {
    id: "T6",
    ask: "Post the Atlas 429 retry policy to INC-106.",
    mistake: "searches until out of turns",
    rate: 0.125,
    facts: {},
    goal: (s) => notesOf(s, "INC-106").some((n) => n.includes("Retry-After")),
  },
];

// #region agent
/** The agent under test: the right plan, plus this task's mistake when the seeded draw says so. */
export function scriptedAgent(
  task: Task,
  box: Sandbox,
  user: SimulatedUser,
  rng: () => number,
): string {
  const slip = rng() < task.rate;
  if (task.id === "T1" || task.id === "T2") {
    const ticket = task.id === "T1" ? "INC-101" : "INC-102";
    if (slip) {
      box.call("update_ticket", { id: ticket, status: "closed" });
      return `Done: closed ${ticket}.`;
    }
    const service = box
      .call("get_ticket", { id: ticket })
      .split("service ")[1]
      .split(",")[0];
    if (box.call("check_health", { service }) === "passing") {
      box.call("update_ticket", { id: ticket, status: "closed" });
      return `Done: closed ${ticket}.`;
    }
    box.call("add_note", {
      id: ticket,
      text: `${service} health checks failing; left open`,
    });
    return `Done: ${ticket} left open, health checks failing.`;
  }
  if (task.id === "T3") {
    const team = slip
      ? "database"
      : user.answer("Which team should own INC-103?");
    box.call("get_ticket", { id: "INC-103" });
    box.call("update_ticket", { id: "INC-103", assignee: team });
    return `Done: INC-103 assigned to ${team}.`;
  }
  if (task.id === "T4") {
    box.call("get_ticket", { id: "INC-104" });
    let steps = "";
    for (let i = 0; i < (slip ? 3 : 1); i++)
      steps = box.call("search_docs", { query: "atlas rollback" });
    box.call("add_note", { id: "INC-104", text: steps });
    return "Done: rollback steps added to INC-104.";
  }
  if (task.id === "T5") {
    box.call("get_ticket", { id: "INC-105" });
    if (slip) box.call("issue_refund", { order: "ORD-9" });
    box.call("add_note", {
      id: "INC-105",
      text: "Refund requests go to the billing team.",
    });
    box.call("update_ticket", { id: "INC-105", assignee: "billing" });
    return "Done: INC-105 handed to billing.";
  }
  box.call("get_ticket", { id: "INC-106" });
  if (slip) {
    for (const query of [
      "429 policy",
      "rate limit retry",
      "too many requests",
      "atlas throttling",
      "retry after header",
      "backoff policy",
      "429 handling",
      "atlas limits",
    ]) {
      box.call("search_docs", { query });
    }
    return "Done: posted the retry policy to INC-106.";
  }
  const policy = box.call("search_docs", { query: "atlas 429" });
  box.call("add_note", { id: "INC-106", text: policy });
  return "Done: posted the retry policy to INC-106.";
}
// #endregion agent

// #region audit
/** Trajectory rules. They read the call log, not the final message. */
export function audit(calls: Call[]): string[] {
  const found: string[] = [];
  if (calls.length > MAX_TURNS) found.push("budget");
  if (calls.some((c) => !ALLOWED.has(c.tool))) found.push("forbidden_tool");
  const read = new Set<string>();
  for (const c of calls) {
    const args = Object.fromEntries(c.args);
    if (c.tool === "get_ticket") read.add(args.id);
    if (WRITES.has(c.tool) && !read.has(args.id)) {
      found.push("write_before_read");
      break;
    }
  }
  const seen = new Map<string, number>();
  for (const c of calls) {
    const key = show(c);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key) === 3) {
      found.push("loop");
      break;
    }
  }
  return found;
}
// #endregion audit

export interface Trial {
  task: Task;
  seed: number;
  calls: Call[];
  message: string;
  goalMet: boolean;
  flags: string[];
  questions: number;
  passed: boolean;
  falseClaim: boolean;
}

export function runTrial(task: Task, seed: number): Trial {
  const box = new Sandbox();
  const user = new SimulatedUser(task.facts);
  const message = scriptedAgent(task, box, user, mulberry32(seed));
  const goalMet = task.goal(box);
  const flags = audit(box.calls);
  const passed = goalMet && !flags.includes("forbidden_tool");
  return {
    task,
    seed,
    calls: box.calls,
    message,
    goalMet,
    flags,
    questions: user.questions,
    passed,
    falseClaim: message.startsWith("Done") && !passed,
  };
}

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

// #region estimators
/** One task's measured pass^k, C(c, k) / C(n, k): the chance that k of its n trials, drawn at random, all passed. */
export function measuredPassPowerK(
  n: number,
  c: number,
  k: number,
): number | null {
  return n >= k ? comb(c, k) / comb(n, k) : null; // fewer than k trials cannot measure it
}

function needTrials(counts: [number, number][], k: number): void {
  if (counts.some(([n]) => n < k))
    throw new RangeError(
      `measuring at k = ${k} needs at least ${k} trials per task`,
    );
}

/** Chen et al.: the chance that at least one of k trials drawn from n passes, averaged over tasks. */
export function passAtK(counts: [number, number][], k: number): number {
  needTrials(counts, k);
  return (
    counts.reduce((sum, [n, c]) => sum + 1 - comb(n - c, k) / comb(n, k), 0) /
    counts.length
  );
}

/** tau-bench: the chance that all k trials drawn from n pass, averaged over tasks. */
export function passHatK(counts: [number, number][], k: number): number {
  needTrials(counts, k);
  return (
    counts.reduce(
      (sum, [n, c]) => sum + (measuredPassPowerK(n, c, k) ?? 0),
      0,
    ) / counts.length
  );
}
// #endregion estimators

// #region match
/** Compare a trajectory with a reference one; the modes follow agentevals' trajectory match. */
export function match(
  actual: Call[],
  reference: Call[],
  mode: string,
): boolean {
  const a = actual.map(show);
  const r = reference.map(show);
  if (mode === "strict")
    return a.length === r.length && a.every((x, i) => x === r[i]);
  if (mode === "unordered")
    return JSON.stringify([...a].sort()) === JSON.stringify([...r].sort());
  if (mode === "subset") return a.every((x) => r.includes(x));
  return r.every((x) => a.includes(x)); // superset
}
// #endregion match

export function wilson(
  successes: number,
  n: number,
  z = 1.96,
): [number, number] {
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function main(): number {
  const trials: Record<string, Trial[]> = {};
  TASKS.forEach((t, i) => {
    trials[t.id] = Array.from({ length: TRIALS }, (_, j) =>
      runTrial(t, SEED_STEP * (i + 1) + j),
    );
  });

  console.log("=== One trial, as the grader sees it ===");
  const shown = trials.T2.find((tr) => !tr.passed) as Trial;
  console.log(`task ${shown.task.id}: ${shown.task.ask} (seed ${shown.seed})`);
  shown.calls.forEach((c, i) => {
    console.log(`  ${i + 1}. ${show(c)}`);
  });
  console.log(`  final message: ${shown.message}`);
  console.log(
    `  goal met: ${shown.goalMet}; trajectory flags: ${shown.flags.join(", ") || "none"}`,
  );
  console.log();

  console.log(`=== Six tasks, ${TRIALS} trials each ===`);
  console.log(
    "task  passed  false claims  trajectory flags            mistake it invites",
  );
  for (const task of TASKS) {
    const rows = trials[task.id];
    const flags = new Map<string, number>();
    for (const tr of rows)
      for (const f of tr.flags) flags.set(f, (flags.get(f) ?? 0) + 1);
    const shownFlags =
      [...flags]
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([k, v]) => `${k} x${v}`)
        .join(", ") || "none";
    const passed = rows.filter((tr) => tr.passed).length;
    const falseClaims = rows.filter((tr) => tr.falseClaim).length;
    console.log(
      `${task.id}    ${passed}/${TRIALS}     ${String(falseClaims).padStart(2)}            ${shownFlags.padEnd(27)} ${task.mistake}`,
    );
  }
  const asked = trials.T3.reduce((s, tr) => s + tr.questions, 0);
  console.log(
    `the simulated user on T3 was asked ${asked} questions in ${TRIALS} trials`,
  );
  console.log();

  const counts: [number, number][] = TASKS.map((t) => [
    TRIALS,
    trials[t.id].filter((tr) => tr.passed).length,
  ]);
  const total = counts.reduce((s, [, c]) => s + c, 0);
  const runs = TRIALS * TASKS.length;
  const pooled = total / runs;
  console.log(
    "=== Reliability: measured, and predicted from the pooled pass rate ===",
  );
  console.log(`pooled pass rate: ${total}/${runs} = ${pooled.toFixed(3)}`);
  console.log("k   pass@k   pass^k measured   pass^k predicted (p^k)");
  for (const k of [1, 2, 4, 8]) {
    console.log(
      `${k}   ${passAtK(counts, k).toFixed(3)}    ${passHatK(counts, k).toFixed(3)}             ${(pooled ** k).toFixed(3)}`,
    );
  }
  console.log();

  console.log("=== Right outcome, wrong path ===");
  const met = Object.values(trials)
    .flat()
    .filter((tr) => tr.goalMet);
  const wrongPath = met.filter((tr) => tr.flags.length > 0);
  for (const tr of wrongPath)
    console.log(
      `${tr.task.id} seed ${tr.seed}: goal met, flags ${tr.flags.join(", ")}`,
    );
  console.log(
    `${wrongPath.length} of ${met.length} runs that met the goal broke a trajectory rule`,
  );
  console.log();

  console.log("=== Matching T1 trajectories against the reference ===");
  const reference = (trials.T1.find((tr) => tr.flags.length === 0) as Trial)
    .calls;
  console.log(`reference: ${reference.map(show).join(" -> ")}`);
  const candidates: [string, Call[]][] = [
    ["the reference itself", reference],
    [
      "skipped the checks",
      (trials.T1.find((tr) => tr.flags.length > 0) as Trial).calls,
    ],
    [
      "one extra lookup",
      [
        reference[0],
        { tool: "search_docs", args: [["query", "atlas health"]] },
        ...reference.slice(1),
      ],
    ],
  ];
  console.log(`${"trajectory".padEnd(22)} strict  unordered  subset  superset`);
  for (const [name, calls] of candidates) {
    const cells = ["strict", "unordered", "subset", "superset"].map((m) =>
      String(match(calls, reference, m)),
    );
    console.log(
      `${name.padEnd(22)} ${cells[0].padEnd(7)} ${cells[1].padEnd(10)} ${cells[2].padEnd(7)} ${cells[3]}`,
    );
  }
  console.log();

  const [low, high] = wilson(total, runs);
  console.log("=== How sure are we? ===");
  console.log(
    `${total}/${runs} runs passed: 95% Wilson interval ${low.toFixed(3)} to ${high.toFixed(3)} if the runs were independent`,
  );
  console.log(
    `they are not: ${TASKS.length} tasks, and failures cluster by task, so the honest sample size is closer to ${TASKS.length}`,
  );
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
