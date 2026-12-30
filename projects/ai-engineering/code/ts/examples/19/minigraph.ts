/**
 * Chapter 19: a graph runtime small enough to read (TypeScript track).
 *
 * LangGraph's ideas, built by hand so they can be run and inspected offline:
 * state channels with reducers, nodes that return partial updates, direct and
 * conditional edges, super-steps, a checkpoint after every super-step, an
 * interrupt that pauses a node and a resume that runs it again, and a fork from
 * an old checkpoint. This is a model of the behaviour, not LangGraph's API; the
 * chapter maps each part onto the real library. Regions: runtime, reducers, rag,
 * approval, fork.
 *
 * The recorded "model" decisions are EXAMPLE replies keyed by the question; the
 * documents are the shipped Kestrel corpus. No network, key or model is involved.
 * Run: node --experimental-strip-types examples/19/minigraph.ts (or pnpm exec tsx).
 */

import { readFileSync } from "node:fs";

// #region runtime
export const START = "__start__";
export const END = "__end__";

type Values = Record<string, unknown>;
type Reducer = (old: unknown, update: unknown) => unknown;
export interface Channel {
  initial: () => unknown;
  reducer?: Reducer; // none: the update replaces the value
}
export interface NodeContext {
  /** Pause the run here and hand `payload` to the caller; returns the resume value. */
  interrupt(payload: unknown): unknown;
}
type NodeFn = (state: Values, ctx: NodeContext) => Promise<Values> | Values;
type Router = (state: Values) => string;

export interface Checkpoint {
  id: number;
  parent: number | null;
  step: number;
  values: Values;
  next: string[]; // nodes to run next; empty means the run is complete
  interrupt?: { node: string; payload: unknown };
}

class Interrupted {
  node: string;
  payload: unknown;
  constructor(node: string, payload: unknown) {
    this.node = node;
    this.payload = payload;
  }
}

export class StateGraph {
  private readonly channels: Record<string, Channel>;
  private readonly nodes = new Map<string, NodeFn>();
  private readonly edges = new Map<string, (string | Router)[]>();
  constructor(channels: Record<string, Channel>) {
    this.channels = channels;
  }
  addNode(name: string, fn: NodeFn): this {
    this.nodes.set(name, fn);
    return this;
  }
  addEdge(from: string, to: string | Router): this {
    this.edges.set(from, [...(this.edges.get(from) ?? []), to]);
    return this;
  }
  compile(options: { recursionLimit?: number } = {}): CompiledGraph {
    return new CompiledGraph(
      this.channels,
      this.nodes,
      this.edges,
      options.recursionLimit ?? 25,
    );
  }
}

export class CompiledGraph {
  /** The checkpointer: every thread's checkpoints, in memory. */
  readonly threads = new Map<string, Checkpoint[]>();
  private readonly channels: Record<string, Channel>;
  private readonly nodes: Map<string, NodeFn>;
  private readonly edges: Map<string, (string | Router)[]>;
  private readonly limit: number;
  constructor(
    channels: Record<string, Channel>,
    nodes: Map<string, NodeFn>,
    edges: Map<string, (string | Router)[]>,
    limit: number,
  ) {
    this.channels = channels;
    this.nodes = nodes;
    this.edges = edges;
    this.limit = limit;
  }

  /** Merge updates into values, channel by channel, through each channel's reducer. */
  private merge(values: Values, updates: [string, Values][]): Values {
    const out = { ...values };
    const writers = new Map<string, string>();
    for (const [node, update] of updates) {
      for (const [key, value] of Object.entries(update)) {
        const channel = this.channels[key];
        if (!channel)
          throw new Error(`node ${node} wrote unknown channel "${key}"`);
        if (!channel.reducer && writers.has(key)) {
          throw new Error(
            `"${writers.get(key)}" and "${node}" both wrote "${key}" in one step; give "${key}" a reducer`,
          );
        }
        writers.set(key, node);
        out[key] = channel.reducer ? channel.reducer(out[key], value) : value;
      }
    }
    return out;
  }

  private successors(node: string, values: Values): string[] {
    return (this.edges.get(node) ?? [])
      .map((e) => (typeof e === "string" ? e : e(values)))
      .filter((n) => n !== END);
  }

  private save(thread: string, cp: Omit<Checkpoint, "id">): Checkpoint {
    const list = this.threads.get(thread) ?? [];
    const saved = { ...cp, id: list.length + 1 };
    this.threads.set(thread, [...list, saved]);
    return saved;
  }

  latest(thread: string): Checkpoint | undefined {
    return this.threads.get(thread)?.at(-1);
  }

  /** Newest first, as LangGraph's get_state_history returns them. */
  history(thread: string): Checkpoint[] {
    return [...(this.threads.get(thread) ?? [])].reverse();
  }

  /** Start a run with input, resume a paused one with { resume }, or continue from a checkpoint id. */
  async invoke(
    input: Values | { resume: unknown } | null,
    thread: string,
    from?: number,
  ): Promise<Checkpoint> {
    let cp: Checkpoint;
    let resume: unknown;
    let hasResume = false;
    if (input && "resume" in input) {
      const last = this.latest(thread);
      if (!last?.interrupt) throw new Error(`thread ${thread} is not paused`);
      cp = last;
      resume = input.resume;
      hasResume = true;
    } else if (from !== undefined) {
      const found = this.threads.get(thread)?.find((c) => c.id === from);
      if (!found) throw new Error(`no checkpoint ${from} on ${thread}`);
      cp = found;
    } else {
      const empty = Object.fromEntries(
        Object.entries(this.channels).map(([k, c]) => [k, c.initial()]),
      );
      const first = this.save(thread, {
        parent: this.latest(thread)?.id ?? null,
        step: -1,
        values: empty,
        next: [START],
      });
      const values = this.merge(empty, [["input", input ?? {}]]);
      cp = this.save(thread, {
        parent: first.id,
        step: 0,
        values,
        next: this.successors(START, values),
      });
    }
    while (cp.next.length > 0) {
      if (cp.step >= this.limit)
        throw new Error(`recursion limit of ${this.limit} super-steps reached`);
      const running = cp.next;
      const updates: [string, Values][] = [];
      try {
        const results = await Promise.all(
          running.map(async (name) => {
            const fn = this.nodes.get(name);
            if (!fn) throw new Error(`no node ${name}`);
            const ctx: NodeContext = {
              interrupt: (payload) => {
                if (hasResume && cp.interrupt?.node === name) return resume;
                throw new Interrupted(name, payload);
              },
            };
            return [name, await fn(cp.values, ctx)] as [string, Values];
          }),
        );
        updates.push(...results);
      } catch (err) {
        if (!(err instanceof Interrupted)) throw err;
        // Nothing from this super-step is kept: on resume, every node in it runs again.
        return this.save(thread, {
          parent: cp.id,
          step: cp.step,
          values: cp.values,
          next: running,
          interrupt: { node: err.node, payload: err.payload },
        });
      }
      hasResume = false;
      const values = this.merge(cp.values, updates);
      const next = [
        ...new Set(running.flatMap((n) => this.successors(n, values))),
      ];
      cp = this.save(thread, {
        parent: cp.id,
        step: cp.step + 1,
        values,
        next,
      });
    }
    return cp;
  }

  /** Time travel: write a new checkpoint that branches from an old one; the old one is never changed. */
  updateState(
    thread: string,
    checkpointId: number,
    update: Values,
    asNode: string,
  ): Checkpoint {
    const base = this.threads.get(thread)?.find((c) => c.id === checkpointId);
    if (!base) throw new Error(`no checkpoint ${checkpointId} on ${thread}`);
    const values = this.merge(base.values, [[asNode, update]]);
    return this.save(thread, {
      parent: base.id,
      step: base.step + 1,
      values,
      next: this.successors(asNode, values),
    });
  }
}
// #endregion runtime

const append: Reducer = (old, update) => [
  ...(old as unknown[]),
  ...(update as unknown[]),
];

// #region reducers
export async function reducerDemo(log: (s: string) => void) {
  const build = (ownerReducer?: Reducer) =>
    new StateGraph({
      notes: { initial: () => [], reducer: append },
      owner: { initial: () => "", reducer: ownerReducer },
    })
      .addNode("read_service_map", () => ({
        notes: ["Relay delivers webhooks"],
        owner: "Relay",
      }))
      .addNode("read_handoff", () => ({
        notes: ["the on-call engineer is incident commander"],
        owner: "on-call",
      }))
      .addEdge(START, "read_service_map")
      .addEdge(START, "read_handoff") // two edges from START: both nodes run in one super-step
      .compile();
  try {
    await build().invoke({}, "t1");
  } catch (err) {
    log(`no reducer on owner: ${(err as Error).message}`);
  }
  const ok = await build((_old, update) => update).invoke({}, "t2");
  log(
    `with reducers: notes = ${JSON.stringify(ok.values.notes)}; owner = ${ok.values.owner}`,
  );
}
// #endregion reducers

// #region rag
const DOCS = readFileSync(
  new URL("../../../shared/kestrel/documents.jsonl", import.meta.url),
  "utf-8",
)
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((l) => JSON.parse(l) as { id: string; title: string; body: string });

/** Index-free search: every document whose text contains the query, first three. */
const search = (query: string) =>
  DOCS.filter((d) => d.body.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 3)
    .map((d) => d.id);

// EXAMPLE: recorded model decisions, keyed by question (and query where it matters).
const DECIDE: Record<string, boolean> = { "Thanks, that helps!": false };
const GRADE: Record<string, string[]> = {
  "who sends our outgoing events|webhook": ["KES-DOC-001"],
};
const REWRITE: Record<string, string> = {
  "who sends our outgoing events": "webhook",
  "what is the office wifi password": "wifi",
};
const ANSWER: Record<string, string> = {
  "who sends our outgoing events": "Relay delivers webhooks (KES-DOC-001).",
  "what is the office wifi password":
    "I searched three times and found nothing on that; I will not guess.",
  "Thanks, that helps!": "You're welcome.",
};

export const MAX_ROUNDS = 3;

export function ragGraph(): CompiledGraph {
  return new StateGraph({
    question: { initial: () => "" },
    query: { initial: () => "" },
    docs: { initial: () => [] },
    rounds: { initial: () => 0 },
    answer: { initial: () => "" },
  })
    .addNode("retrieve", (s) => {
      const q = String(s.query || s.question);
      const found = search(q);
      const kept = GRADE[`${s.question}|${q}`] ?? []; // the grader keeps only what bears on the question
      return {
        docs: found.filter((id) => kept.includes(id)),
        rounds: Number(s.rounds) + 1,
      };
    })
    .addNode("rewrite", (s) => ({
      query: REWRITE[String(s.question)] ?? String(s.question),
    }))
    .addNode("respond", (s) => ({ answer: ANSWER[String(s.question)] }))
    .addEdge(START, (s) =>
      DECIDE[String(s.question)] === false ? "respond" : "retrieve",
    )
    .addEdge("retrieve", (s) =>
      (s.docs as string[]).length > 0 || Number(s.rounds) >= MAX_ROUNDS
        ? "respond"
        : "rewrite",
    )
    .addEdge("rewrite", "retrieve")
    .addEdge("respond", END)
    .compile();
}
// #endregion rag

// #region approval
export let refundsIssued = 0;
export let approveStarts = 0;

export function refundGraph(): CompiledGraph {
  return new StateGraph({
    issue: { initial: () => "" },
    amount: { initial: () => 0 },
    decision: { initial: () => "" },
    log: { initial: () => [], reducer: append },
  })
    .addNode("check", (s) => ({ log: [`check ${s.issue}: $${s.amount}`] }))
    .addNode("approve", (s, ctx) => {
      approveStarts += 1; // runs again on resume: keep side effects out of this part
      if (Number(s.amount) <= 100)
        return {
          decision: "auto",
          log: ["approve: under $100, no person needed"],
        };
      const answer = ctx.interrupt({
        ask: `Refund $${s.amount} for ${s.issue}?`,
      });
      return {
        decision: String(answer),
        log: [`approve: operator said ${answer}`],
      };
    })
    .addNode("refund", (s) => {
      // Only a clear yes pays: "No", "reject" and a missing answer do not.
      if (s.decision !== "yes" && s.decision !== "auto")
        return { log: ["refund: not issued"] };
      refundsIssued += 1; // the side effect lives after the interrupt, in its own node
      return { log: [`refund: issued $${s.amount}`] };
    })
    .addEdge(START, "check")
    .addEdge("check", "approve")
    .addEdge("approve", "refund")
    .addEdge("refund", END)
    .compile();
}
// #endregion approval

export async function main(): Promise<string[]> {
  const out: string[] = [];
  const log = (s: string) => out.push(s);

  log("== 1. reducers: two nodes write in the same super-step");
  await reducerDemo(log);

  log("");
  log(`== 2. agentic RAG with at most ${MAX_ROUNDS} searches`);
  const rag = ragGraph();
  for (const [i, question] of [
    "who sends our outgoing events",
    "what is the office wifi password",
    "Thanks, that helps!",
  ].entries()) {
    const done = await rag.invoke({ question }, `q${i + 1}`);
    const path = rag
      .history(`q${i + 1}`)
      .reverse()
      .filter((c) => c.step >= 0)
      .map((c) => c.next.join("+") || "end");
    log(`${question}`);
    log(
      `  searches: ${done.values.rounds}; path: ${path.join(" > ")}; checkpoints: ${rag.threads.get(`q${i + 1}`)?.length}`,
    );
    log(`  answer: ${done.values.answer}`);
  }

  log("");
  log("== 3. an approval that pauses the run");
  const refunds = refundGraph();
  const paused = await refunds.invoke(
    { issue: "KES-ISSUE-007", amount: 480 },
    "r1",
  );
  log(
    `paused at ${paused.interrupt?.node}: ${JSON.stringify(paused.interrupt?.payload)}`,
  );
  log(
    `approve node started ${approveStarts} time(s); refunds issued: ${refundsIssued}`,
  );
  const resumed = await refunds.invoke({ resume: "yes" }, "r1");
  log(`resumed: ${JSON.stringify(resumed.values.log)}`);
  log(
    `approve node started ${approveStarts} time(s); refunds issued: ${refundsIssued}`,
  );
  for (const c of refunds.history("r1")) {
    log(
      `  checkpoint ${c.id} (parent ${c.parent ?? "-"}), step ${c.step}: next ${c.next.join(",") || "(done)"}${c.interrupt ? ", paused" : ""}`,
    );
  }

  log("");
  log("== 4. time travel: fork from the checkpoint before approval");
  const before = refunds
    .history("r1")
    .find((c) => c.next.includes("approve") && !c.interrupt);
  if (!before) throw new Error("no checkpoint before approve");
  const fork = refunds.updateState("r1", before.id, { amount: 60 }, "check");
  const branched = await refunds.invoke(null, "r1", fork.id);
  log(
    `forked from checkpoint ${before.id} as checkpoint ${fork.id}: ${JSON.stringify(branched.values.log)}`,
  );
  log(
    `original branch still ends with: ${JSON.stringify((resumed.values.log as string[]).slice(-1))}`,
  );
  log(
    `checkpoints on the thread: ${refunds.threads.get("r1")?.length}; refunds issued: ${refundsIssued}`,
  );
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await main()) console.log(line);
}
