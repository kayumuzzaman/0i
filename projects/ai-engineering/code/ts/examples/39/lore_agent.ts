/**
 * Chapter 39 example: an agent loop with a step budget and an approval pause.
 *
 * The loop asks the model for its next step, runs the tool it names, appends the result
 * to the transcript and asks again, until the model answers or the budget runs out. A
 * write tool pauses the loop; the operator's decision goes back to the model, and an
 * approval sent twice with the same key returns the stored outcome without acting again.
 *
 * Offline (the default) the model is a recording: each reply is looked up by a hash of
 * the exact messages the loop sends, so a change in the transcript finds no reply. The
 * replies in recordings.json are EXAMPLE text written for this book. With LIVE=1 the loop
 * asks a local model through the book's shared live switch instead (see Run the code).
 *
 * Run: node examples/39/lore_agent.ts   (live: LIVE=1 pnpm exec tsx examples/39/lore_agent.ts,
 * because the shared live module needs tsx, not Node's type stripping)
 * Re-record the authored replies: node examples/39/lore_agent.ts --record
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// #region model
export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Model {
  reply(messages: Message[]): Promise<string>;
}

export const keyOf = (messages: Message[]): string =>
  createHash("sha256")
    .update(JSON.stringify(messages))
    .digest("hex")
    .slice(0, 16);

/** Answers only what was recorded. A request nobody recorded is an error, not a guess. */
export class RecordedModel implements Model {
  private readonly recordings: Record<string, string>;
  constructor(recordings: Record<string, string>) {
    this.recordings = recordings;
  }

  async reply(messages: Message[]): Promise<string> {
    const text = this.recordings[keyOf(messages)];
    if (text === undefined)
      throw new Error(`no recording for ${keyOf(messages)}`);
    return text;
  }
}
// #endregion model

// #region loop
export interface Tool {
  name: string;
  description: string;
  needsApproval: boolean;
  run: (args: Record<string, unknown>) => unknown;
}

export interface Step {
  tool?: string;
  args?: Record<string, unknown>;
  observation?: unknown;
  answer?: string;
}

export interface Turn {
  status: "completed" | "paused_for_approval" | "budget_exhausted" | "error";
  steps: Step[];
  answer?: string;
  /** Set while paused: the call that waits for a person. */
  waiting?: { tool: string; args: Record<string, unknown> };
}

interface Plan {
  thought?: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  answer?: string;
}

/** Cut the JSON object out of a reply; models wrap it in prose or code fences. */
export function parsePlan(raw: string): Plan {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start)
    throw new SyntaxError("no JSON object in the reply");
  return JSON.parse(raw.slice(start, end + 1)) as Plan;
}

export class AgentLoop {
  readonly messages: Message[];
  readonly steps: Step[] = [];
  private paused?: { tool: Tool; args: Record<string, unknown>; raw: string };
  private decided?: { tool: Tool; args: Record<string, unknown>; raw: string };
  private readonly outcomes = new Map<
    string,
    { payload: string; turn: Turn }
  >();

  private readonly model: Model;
  private readonly tools: Tool[];
  private readonly maxSteps: number;

  constructor(model: Model, tools: Tool[], prompt: string, maxSteps = 5) {
    this.model = model;
    this.tools = tools;
    this.maxSteps = maxSteps;
    const list = tools.map((t) => `- ${t.name}: ${t.description}`).join("\n");
    this.messages = [
      {
        role: "system",
        content: `Tools:\n${list}\nReply with one JSON object: {"tool": ..., "arguments": {...}} or {"answer": ...}.`,
      },
      { role: "user", content: prompt },
    ];
  }

  /** Append a reply and its result. Observations are numbered, never given random ids. */
  private observe(raw: string, tool: string, value: unknown): void {
    this.messages.push(
      { role: "assistant", content: raw },
      {
        role: "user",
        content: `Observation ${this.steps.length} from ${tool}: ${JSON.stringify(value)}`,
      },
    );
  }

  async run(): Promise<Turn> {
    while (this.steps.length < this.maxSteps) {
      const raw = await this.model.reply(this.messages);
      let plan: Plan;
      try {
        plan = parsePlan(raw);
      } catch (error) {
        // A reply the loop cannot read is the model's mistake: tell it, and go on.
        this.steps.push({ observation: { error: (error as Error).message } });
        this.observe(raw, "loop", { error: (error as Error).message });
        continue;
      }
      if (typeof plan.answer === "string") {
        this.steps.push({ answer: plan.answer });
        return { status: "completed", steps: this.steps, answer: plan.answer };
      }
      const tool = this.tools.find((t) => t.name === plan.tool);
      const args = plan.arguments ?? {};
      if (!tool) {
        const error = { error: `unknown tool ${plan.tool}` };
        this.steps.push({ tool: plan.tool, args, observation: error });
        this.observe(raw, String(plan.tool), error);
        continue;
      }
      if (tool.needsApproval) {
        this.paused = { tool, args, raw };
        this.steps.push({ tool: tool.name, args });
        return {
          status: "paused_for_approval",
          steps: this.steps,
          waiting: { tool: tool.name, args },
        };
      }
      const observation = tool.run(args);
      this.steps.push({ tool: tool.name, args, observation });
      this.observe(raw, tool.name, observation);
    }
    return { status: "budget_exhausted", steps: this.steps };
  }

  /** The operator's decision. The same key twice returns the stored turn, once. */
  async decide(approved: boolean, key: string): Promise<Turn> {
    // The call this decision is about: the waiting one, or the one decided last.
    const call = this.paused ?? this.decided;
    const payload = JSON.stringify([approved, call?.tool.name, call?.args]);
    const stored = this.outcomes.get(key);
    if (stored) {
      if (stored.payload !== payload)
        throw new Error("key reused for another decision");
      return stored.turn;
    }
    const paused = this.paused;
    if (!paused) throw new Error("nothing waits for a decision");
    this.paused = undefined;
    this.decided = paused;
    const observation = approved
      ? paused.tool.run(paused.args)
      : { rejected: "the operator said no" };
    const step = this.steps[this.steps.length - 1];
    if (step) step.observation = observation;
    this.observe(paused.raw, paused.tool.name, observation);
    const turn = await this.run();
    this.outcomes.set(key, { payload, turn });
    return turn;
  }
}
// #endregion loop

// #region scenario
/** Kestrel's tools, as functions that count how often they ran. No cluster is touched. */
export function kestrelTools(counts: Record<string, number>): Tool[] {
  const count = (name: string) => {
    counts[name] = (counts[name] ?? 0) + 1;
  };
  return [
    {
      name: "search_docs",
      description: "search the runbooks; arguments {query}",
      needsApproval: false,
      run: (args) => {
        count("search_docs");
        return typeof args.query === "string" && args.query.length > 0
          ? [
              "RB-12: restart auth-service when p99 latency stays above 1000 ms for 10 min",
            ]
          : { error: "query must be a non-empty string" };
      },
    },
    {
      name: "query_metrics",
      description: "latest p99 latency of a service; arguments {service}",
      needsApproval: false,
      run: (args) => {
        count("query_metrics");
        return { service: args.service, p99_ms: 1450, minutes_above_1000: 14 };
      },
    },
    {
      name: "restart_service",
      description:
        "restart a deployment (needs approval); arguments {deployment}",
      needsApproval: true,
      run: (args) => {
        count("restart_service");
        return { restarted: args.deployment };
      },
    },
  ];
}

export const PROMPT =
  "auth-service is slow. Restart it if the runbook says so.";

/** The authored replies, in the order a model would give them. Used only by --record. */
export const SCRIPT: Record<string, string[]> = {
  incident: [
    '{"thought": "Find the runbook first.", "tool": "search_docs", "arguments": {"query": ""}}',
    '{"thought": "The query was empty.", "tool": "search_docs", "arguments": {"query": "auth-service latency"}}',
    '{"thought": "Check the numbers.", "tool": "query_metrics", "arguments": {"service": "auth-service"}}',
    '{"thought": "1450 ms for 14 min: RB-12 applies.", "tool": "restart_service", "arguments": {"deployment": "auth-service"}}',
    '{"thought": "Done.", "answer": "Restarted auth-service per RB-12: p99 was 1450 ms for 14 minutes."}',
  ],
  stubborn: [
    '{"tool": "search_docs", "arguments": {"query": "auth-service"}}',
    '{"tool": "search_docs", "arguments": {"query": "auth-service latency"}}',
    '{"tool": "search_docs", "arguments": {"query": "auth-service latency runbook"}}',
  ],
};
// #endregion scenario

const HERE = fileURLToPath(new URL(".", import.meta.url));
const RECORDINGS = `${HERE}recordings.json`;

/** --record: replay the authored script and store each reply under its request's key. */
class ScriptModel implements Model {
  readonly recorded: Record<string, string> = {};
  private readonly replies: string[];
  constructor(replies: string[]) {
    this.replies = replies;
  }
  async reply(messages: Message[]): Promise<string> {
    const text = this.replies.shift();
    if (text === undefined) throw new Error("the script ran out of replies");
    this.recorded[keyOf(messages)] = text;
    return text;
  }
}

type LiveModule = typeof import("../../shared/live/index.ts");

/** LIVE=1: a local model. Loaded only then, so the offline run needs nothing but Node. */
async function liveModel(): Promise<Model | null> {
  const where = "../../shared/live/index.ts";
  const live = (await import(where)) as LiveModule;
  // The switch ignores LIVE=1 inside a test run, so a test stays recorded.
  if (!live.isLive()) return null;
  const provider = live.providerFromEnv();
  return { reply: async (messages) => (await provider.chat(messages)).text };
}

const show = (value: unknown) => JSON.stringify(value);

function printSteps(steps: Step[], from: number): void {
  steps.slice(from).forEach((s, i) => {
    const n = from + i + 1;
    if (s.answer !== undefined) console.log(`  ${n}. answer: ${s.answer}`);
    else {
      const seen =
        s.observation === undefined ? "(waiting)" : show(s.observation);
      console.log(`  ${n}. ${s.tool ?? "?"} ${show(s.args ?? {})} -> ${seen}`);
    }
  });
}

async function main(): Promise<void> {
  const record = process.argv.includes("--record");
  const liveOne = process.env.LIVE === "1" ? await liveModel() : null;
  const live = liveOne !== null;
  const recordings: Record<string, string> = record
    ? {}
    : (JSON.parse(readFileSync(RECORDINGS, "utf8")) as Record<string, string>);
  const modelFor = async (name: string) => {
    if (liveOne) return liveOne;
    if (record) return new ScriptModel([...(SCRIPT[name] ?? [])]);
    return new RecordedModel(recordings);
  };
  if (live)
    console.log(
      "LIVE=1: asking a local model; this output is not the book's recording.",
    );

  console.log(`Turn 1: "${PROMPT}" (budget 5 model calls)`);
  const counts: Record<string, number> = {};
  const model1 = await modelFor("incident");
  let calls = 0;
  const counted: Model = { reply: (m) => (calls++, model1.reply(m)) };
  const agent = new AgentLoop(counted, kestrelTools(counts), PROMPT);
  const first = await agent.run();
  printSteps(first.steps, 0);
  console.log(`  status: ${first.status}; waiting for: ${show(first.waiting)}`);
  const shown = first.steps.length;
  const approved = await agent.decide(true, "approve-7f3a");
  printSteps(approved.steps, shown - 1);
  console.log(`  status: ${approved.status}`);
  const again = await agent.decide(true, "approve-7f3a");
  console.log(
    `  the same approval sent again: status ${again.status}, same turn: ${again === approved}`,
  );
  console.log(`  tool runs: ${show(counts)}`);
  console.log(`  model calls: ${calls}`);

  console.log(`\nTurn 2: a model that never answers (budget 3)`);
  const model2 = await modelFor("stubborn");
  const stubborn = new AgentLoop(
    model2,
    kestrelTools({}),
    "Find the auth-service runbook.",
    3,
  );
  const second = await stubborn.run();
  printSteps(second.steps, 0);
  console.log(`  status: ${second.status}`);

  if (record) {
    const all = {
      ...(model1 as ScriptModel).recorded,
      ...(model2 as ScriptModel).recorded,
    };
    writeFileSync(RECORDINGS, `${JSON.stringify(all, null, 2)}\n`);
    console.log(
      `\nrecorded ${Object.keys(all).length} replies in recordings.json`,
    );
  }
}

const entry = process.argv[1];
if (
  entry &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  await main();
}
