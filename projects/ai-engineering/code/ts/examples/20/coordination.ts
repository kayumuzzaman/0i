/**
 * EXAMPLE: three ways to coordinate agents on one Kestrel issue, and what each costs.
 *
 * No model is called. Every reply a worker gives is a scripted fixture written
 * for this book (`SCRIPTED` below), and every tool result is built from the
 * synthetic Kestrel data, so the run is deterministic and needs no key. What
 * the example measures is real arithmetic on those messages: how many model
 * calls each coordination pattern makes, and how many words of context each
 * call has to read. Words are a stand-in for tokens here, and are labelled so.
 *
 * Run it with `pnpm exec tsx examples/20/coordination.ts` from `code/ts`
 * (or `node examples/20/coordination.ts` on Node 22). The Python twin,
 * `code/py/examples/20/coordination.py`, prints the same lines, and both are
 * recorded in `coordination.txt`.
 */

// #region fixture
const ISSUE =
  "KES-ISSUE-005: Our fictional invoice lists more writes than unique " +
  "accepted operation IDs. Several rows share an idempotency key. " +
  "Are retries being billed?";

/** Tool descriptions every agent that holds the tool must read on every call. */
const TOOLS: Record<string, string> = {
  read_invoice:
    "Return the rows of one Kestrel usage invoice with operation id, key and status.",
  read_ledger:
    "Return the platform write ledger for one tenant, one line per accepted write.",
  read_doc:
    "Return the text of one Kestrel document by id, for example KES-DOC-024.",
  post_finding: "Write a finding with its evidence to the shared record.",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Raw tool output, built from the synthetic data: 12 invoice rows, 3 of them repeats. */
const INVOICE_ROWS = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  const id = pad(Math.min(n, 9));
  return `row ${n} op=OP-${id} key=K-${id} qty=1 status=accepted`;
}).join("\n");
const LEDGER_LINES = Array.from({ length: 9 }, (_, i) => {
  const n = i + 1;
  return `write K-${pad(n)} accepted once; ${n === 9 ? "2 retries deduplicated" : "no retries"}`;
}).join("\n");
const DOC_024 =
  "Platform usage invoice rules. A billable write is one accepted operation. " +
  "Retries that carry the same idempotency key are one operation and are " +
  "billed once. An invoice line must reference a unique accepted operation " +
  "ID. Duplicate rows are a rendering defect, not extra usage.";

/** What each specialist says back. Scripted for this book; not model output. */
const SCRIPTED: Record<string, string> = {
  billing:
    "Invoice has 12 rows but 9 unique operation IDs; rows 10 to 12 repeat OP-09. KES-DOC-024 bills unique accepted operations.",
  platform:
    "Ledger accepted 9 writes; key K-09 had 2 retries that dedupe dropped. Billing 12 would charge the retries.",
  reviewer:
    "Approved: the finding cites KES-DOC-024 and the ledger and answers the question asked.",
};
// #endregion fixture

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Counts model calls and the words of context each one reads. */
class Meter {
  readonly calls: [string, number][] = [];

  call(who: string, ...context: string[]): void {
    this.calls.push([who, context.reduce((sum, part) => sum + words(part), 0)]);
  }

  summary(name: string): string {
    const total = this.calls.reduce((sum, [, n]) => sum + n, 0);
    const largest = Math.max(...this.calls.map(([, n]) => n));
    return `${name.padEnd(22)} calls=${String(this.calls.length).padStart(2)}  words read=${String(total).padStart(5)}  largest context=${String(largest).padStart(4)}`;
  }
}

function toolText(names: string[]): string {
  return names.map((name) => `${name}: ${TOOLS[name]}`).join(" ");
}

// #region patterns
/** One agent holds every instruction and tool; its history keeps every raw result. */
function singleAgent(): Meter {
  const meter = new Meter();
  const system =
    "You triage Kestrel billing issues. Check invoice rules, check the " +
    "platform ledger, review your own finding. " +
    toolText(Object.keys(TOOLS));
  const history = [ISSUE];
  for (const raw of [INVOICE_ROWS, DOC_024, LEDGER_LINES]) {
    meter.call("agent", system, ...history);
    history.push(raw); // the tool result stays in the conversation
  }
  meter.call("agent", system, ...history); // final answer
  return meter;
}

/** Agents as tools: each worker sees a short brief and returns only a summary. */
function supervisorWithWorkers(): Meter {
  const meter = new Meter();
  const system =
    "You coordinate specialists. Send each a short brief; keep only their summaries.";
  const briefs: [string, string, string[], string[]][] = [
    [
      "billing",
      `Count unique accepted operations on the invoice for: ${ISSUE}`,
      ["read_invoice", "read_doc"],
      [INVOICE_ROWS, DOC_024],
    ],
    [
      "platform",
      `Check the ledger for retries on the same keys for: ${ISSUE}`,
      ["read_ledger"],
      [LEDGER_LINES],
    ],
  ];
  const summaries: string[] = [];
  for (const [name, brief, tools, raws] of briefs) {
    meter.call("supervisor", system, ISSUE, ...summaries);
    const workerHistory = [brief];
    for (const raw of raws) {
      meter.call(name, toolText(tools), ...workerHistory);
      workerHistory.push(raw);
    }
    meter.call(name, toolText(tools), ...workerHistory);
    summaries.push(SCRIPTED[name]); // only the summary goes back
  }
  meter.call("supervisor", system, ISSUE, ...summaries);
  meter.call(
    "reviewer",
    "Check that the finding cites evidence.",
    ISSUE,
    ...summaries,
  );
  meter.call("supervisor", system, ISSUE, ...summaries, SCRIPTED.reviewer);
  return meter;
}

/** Every agent posts to one transcript and every agent reads all of it. */
function broadcastMesh(rounds = 2): Meter {
  const meter = new Meter();
  const transcript = [ISSUE];
  const posts: [string, string[]][] = [
    ["billing", [INVOICE_ROWS, DOC_024]],
    ["platform", [LEDGER_LINES]],
    ["reviewer", []],
  ];
  for (let round = 0; round < rounds; round++) {
    for (const [name, raws] of posts) {
      meter.call(name, toolText(Object.keys(TOOLS)), ...transcript);
      transcript.push(...raws, SCRIPTED[name]); // raw evidence is shared too
    }
  }
  return meter;
}
// #endregion patterns

// #region guard
/** Stops a run when a handoff repeats or the hop budget runs out. */
class HandoffGuard {
  private readonly seen = new Set<string>();
  private hops = 0;
  private readonly maxHops: number;

  constructor(maxHops: number) {
    this.maxHops = maxHops;
  }

  allow(source: string, target: string): string {
    const edge = `${source}->${target}`;
    if (this.seen.has(edge)) {
      return `stop: ${source} -> ${target} repeats, escalate to a person`;
    }
    if (this.hops >= this.maxHops) {
      return `stop: hop budget of ${this.maxHops} spent`;
    }
    this.seen.add(edge);
    this.hops += 1;
    return "ok";
  }
}

/** A shared record where each key has one owner and every write is versioned. */
class Blackboard {
  private readonly entries = new Map<string, [string, string][]>();
  private readonly owners: Record<string, string>;

  constructor(owners: Record<string, string>) {
    this.owners = owners;
  }

  write(agent: string, key: string, value: string): string {
    const owner = this.owners[key];
    if (owner !== agent) {
      return `rejected: ${agent} may not write ${key} (owner: ${owner})`;
    }
    const versions = this.entries.get(key) ?? [];
    versions.push([agent, value]);
    this.entries.set(key, versions);
    return `v${versions.length} of ${key} by ${agent}`;
  }

  read(keys: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const key of keys) {
      const versions = this.entries.get(key);
      if (versions) out[key] = versions[versions.length - 1][1];
    }
    return out;
  }
}
// #endregion guard

function main(): void {
  console.log("Issue:", ISSUE);
  console.log(
    `Raw tool output: invoice ${words(INVOICE_ROWS)} words, doc ${words(DOC_024)} words, ledger ${words(LEDGER_LINES)} words`,
  );
  console.log();
  console.log(
    "1. Context cost of three coordination patterns (words, not tokens)",
  );
  const runs: [string, () => Meter][] = [
    ["single agent", singleAgent],
    ["supervisor + workers", supervisorWithWorkers],
    ["broadcast mesh", () => broadcastMesh()],
  ];
  for (const [name, run] of runs) {
    const meter = run();
    console.log(meter.summary(name));
    const perAgent = new Map<string, number>();
    for (const [who, n] of meter.calls)
      perAgent.set(who, (perAgent.get(who) ?? 0) + n);
    console.log(
      `    by agent: ${[...perAgent].map(([who, n]) => `${who} ${n}`).join(", ")}`,
    );
  }
  console.log();
  console.log("2. A handoff loop, stopped by a guard");
  const guard = new HandoffGuard(5);
  const scriptedHandoffs: [string, string][] = [
    ["triage", "billing"],
    ["billing", "platform"],
    ["platform", "billing"],
    ["billing", "platform"],
  ];
  for (const [source, target] of scriptedHandoffs) {
    console.log(`   ${source} -> ${target}: ${guard.allow(source, target)}`);
  }
  console.log();
  console.log("3. A blackboard with one owner per key");
  const board = new Blackboard({
    finding: "billing",
    evidence: "platform",
    verdict: "reviewer",
  });
  console.log("  ", board.write("billing", "finding", SCRIPTED.billing));
  console.log("  ", board.write("platform", "evidence", SCRIPTED.platform));
  console.log("  ", board.write("platform", "finding", "Retries are billed."));
  const seen = board.read(["finding", "evidence"]);
  const seenWords = Object.values(seen).reduce((sum, v) => sum + words(v), 0);
  console.log(
    `   reviewer reads ${Object.keys(seen).sort().join(", ")} (${seenWords} words)`,
  );
  console.log("  ", board.write("reviewer", "verdict", SCRIPTED.reviewer));
}

main();
