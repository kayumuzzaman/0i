/**
 * Chapter 18: an agent loop from scratch (TypeScript track).
 *
 * The loop sends the conversation to a model through Chapter 7's Provider
 * contract, runs the tools it asks for, sends every observation back and decides
 * when to stop: a final answer, a step budget, a token budget, a repeated call or
 * too many failed calls. Regions the chapter shows: prompt, tools, agent, recording,
 * react.
 *
 * Offline by default: the model is a recording, and each recorded turn checks
 * the request it receives, so the observation really has to go back.
 * With LIVE=1 the same loop runs against a local model through the shared live
 * switch (code/ts/shared/live, Ollama's OpenAI-compatible endpoint; see Run the
 * code). Live output is not recorded in this book.
 * Run: node --experimental-strip-types examples/18/loop.ts (or pnpm exec tsx).
 */

import { readFileSync } from "node:fs";
import type {
  ChatOptions,
  ChatResult,
  Message,
  Provider,
  Tool,
} from "../07/contract.ts";

const KESTREL = new URL("../../../shared/kestrel/", import.meta.url);
const rows = (file: string) =>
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
const ISSUES = rows("issues.jsonl").map(
  (l) => JSON.parse(l) as Record<string, string>,
);
const [head, ...incidentRows] = rows("incidents.csv");
const INCIDENTS = incidentRows.map((l) => {
  const cells = csvCells(l);
  return Object.fromEntries(
    csvCells(head).map((c, i) => [c, cells[i]]),
  ) as Record<string, string>;
});

// #region prompt
export const SYSTEM_PROMPT = [
  "You are Kestrel's on-call assistant. Answer from the tools, not from memory.",
  "Work in steps. In each step, say in one sentence what you will check next and why,",
  "then call the tools you need; call independent tools together.",
  "After each observation, decide whether you can answer. When you can, answer without",
  "calling a tool, cite the ids you used, and say what you could not find.",
].join("\n");
// #endregion prompt

// #region tools
interface AgentTool extends Tool {
  run(args: Record<string, unknown>): unknown;
}

export const TOOLS: AgentTool[] = [
  {
    name: "list_issues",
    description:
      "List Kestrel issues with a given status and, optionally, priority (P1 is most urgent).",
    parameters: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["open", "in_progress", "resolved", "closed"],
        },
        priority: { type: "string", enum: ["P1", "P2", "P3"] },
      },
      required: ["status"],
      additionalProperties: false,
    },
    run: ({ status, priority }) =>
      ISSUES.filter(
        (i) =>
          i.status === status &&
          (priority === undefined || i.priority === priority),
      ).map((i) => ({ id: i.id, title: i.title, priority: i.priority })),
  },
  {
    name: "incident_for_issue",
    description:
      "Read the incident linked to an issue id such as KES-ISSUE-004: severity, minutes and affected requests.",
    parameters: {
      type: "object",
      properties: { issue_id: { type: "string" } },
      required: ["issue_id"],
      additionalProperties: false,
    },
    run: ({ issue_id }) => {
      const r = INCIDENTS.find((x) => x.issue_id === issue_id);
      if (!r) throw new Error(`no incident is linked to ${issue_id}`);
      return {
        id: r.id,
        severity: r.severity,
        minutes: Number(r.duration_minutes),
        affected_requests: Number(r.affected_requests),
      };
    },
  },
];

export function runTool(
  name: string,
  argText: string,
): { ok: boolean; text: string } {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool)
    return {
      ok: false,
      text: `error: no tool ${name}; available: ${TOOLS.map((t) => t.name).join(", ")}`,
    };
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(argText);
  } catch {
    return { ok: false, text: "error: arguments are not valid JSON" };
  }
  // null, a number or a list is valid JSON too, but it holds no named arguments.
  if (typeof args !== "object" || args === null || Array.isArray(args))
    return { ok: false, text: "error: arguments must be a JSON object" };
  const spec = tool.parameters as {
    properties: Record<string, { enum?: string[] }>;
    required: string[];
  };
  for (const key of spec.required)
    if (!(key in args))
      return { ok: false, text: `error: "${key}" is required` };
  for (const [key, value] of Object.entries(args)) {
    const allowed = spec.properties[key]?.enum;
    if (!spec.properties[key])
      return { ok: false, text: `error: unexpected argument "${key}"` };
    if (allowed && !allowed.includes(value as string)) {
      return {
        ok: false,
        text: `error: "${key}" must be one of ${allowed.join(", ")}`,
      };
    }
  }
  try {
    return { ok: true, text: JSON.stringify(tool.run(args)) };
  } catch (err) {
    return { ok: false, text: `error: ${(err as Error).message}` };
  }
}
// #endregion tools

// #region agent
export type StopReason =
  | "answered"
  | "step_budget"
  | "token_budget"
  | "repeated_call"
  | "too_many_errors"
  | "model_stopped";

export interface Budget {
  maxSteps: number;
  maxTokens: number; // input + output tokens over the whole run
  maxErrors: number; // failed tool calls over the whole run
}

export interface RunResult {
  stop: StopReason;
  answer: string;
  steps: number;
  tokens: number;
  observations: string[];
}

/** Canonical JSON: the same call written with keys in another order has one fingerprint. */
export function canonical(text: string): string {
  try {
    const sortKeys = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(sortKeys);
      if (v === null || typeof v !== "object") return v;
      const entries = Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1));
      return Object.fromEntries(entries.map(([k, x]) => [k, sortKeys(x)]));
    };
    return JSON.stringify(sortKeys(JSON.parse(text)));
  } catch {
    return text;
  }
}

export async function runAgent(
  provider: Provider,
  question: string,
  budget: Budget,
  log: (line: string) => void,
): Promise<RunResult> {
  const messages: Message[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: question },
  ];
  const options: ChatOptions = {
    tools: TOOLS.map(({ name, description, parameters }) => ({
      name,
      description,
      parameters,
    })),
    maxTokens: 400,
  };
  const seen = new Map<string, number>(); // call fingerprint -> step it was answered
  const observations: string[] = [];
  let tokens = 0;
  let errors = 0;
  const finish = (
    stop: StopReason,
    steps: number,
    answer: string,
  ): RunResult => {
    log(`stop: ${stop} after ${steps} step(s), ${tokens} tokens`);
    return { stop, answer, steps, tokens, observations };
  };
  const partial = (why: string) =>
    `${why} What I found so far: ${observations.length ? observations.join(" | ") : "nothing"}.`;

  for (let step = 1; step <= budget.maxSteps; step++) {
    const reply: ChatResult = await provider.chat(messages, options);
    tokens += reply.usage.inputTokens + reply.usage.outputTokens;
    log(`step ${step}: ${reply.text || "(no text)"}`);
    if (reply.stopReason !== "tool_calls" && reply.toolCalls.length === 0) {
      if (reply.stopReason !== "stop")
        return finish(
          "model_stopped",
          step,
          partial(`The model stopped (${reply.stopReason}).`),
        );
      return finish("answered", step, reply.text);
    }
    if (tokens > budget.maxTokens)
      return finish(
        "token_budget",
        step,
        partial("I ran out of token budget."),
      );
    // Record the turn as text: Chapter 7's Message has no tool role.
    const asked = reply.toolCalls
      .map((c) => `${c.name} ${c.arguments} (${c.id})`)
      .join("; ");
    messages.push({
      role: "assistant",
      content: `${reply.text}\nCalling: ${asked}`.trim(),
    });
    for (const call of reply.toolCalls) {
      const key = `${call.name} ${canonical(call.arguments)}`;
      const first = seen.get(key);
      if (first !== undefined) {
        log(`  repeated: ${key} was already answered at step ${first}`);
        return finish(
          "repeated_call",
          step,
          partial("I was repeating a call I had already made."),
        );
      }
      const result = runTool(call.name, call.arguments);
      log(`  ${call.id} ${call.name} ${call.arguments} -> ${result.text}`);
      if (result.ok) {
        seen.set(key, step); // a failed call may be tried again
        observations.push(`${call.name} ${call.arguments}: ${result.text}`);
      } else errors += 1;
      messages.push({
        role: "user",
        content: `Observation for ${call.id} (${call.name}): ${result.text}`,
      });
    }
    if (errors >= budget.maxErrors)
      return finish(
        "too_many_errors",
        step,
        partial(`${errors} tool calls failed.`),
      );
  }
  return finish(
    "step_budget",
    budget.maxSteps,
    partial(`I used all ${budget.maxSteps} steps.`),
  );
}
// #endregion agent

// #region recording
interface Turn {
  check: (messages: Message[]) => string | null;
  text: string;
  calls?: [string, string][]; // [name, arguments]
  tokens: [number, number]; // EXAMPLE usage: [input, output]
}

/** Chapter 7's Provider, played from a recording that checks each request. */
export class RecordedProvider implements Provider {
  id = "recorded";
  supportsStructuredOutput = false;
  supportsPromptCaching = false;
  supportsTools = true;
  private turn = 0;
  private readonly turns: Turn[];
  constructor(turns: Turn[]) {
    this.turns = turns;
  }
  getModelId(alias: string): string {
    return alias;
  }
  async *streamChat(messages: Message[], options?: ChatOptions) {
    yield { type: "done" as const, result: await this.chat(messages, options) };
  }
  async chat(messages: Message[], _options?: ChatOptions): Promise<ChatResult> {
    const t = this.turns[this.turn];
    if (!t)
      throw new Error("unrecorded request: the recording has no more turns");
    const why = t.check(messages);
    if (why)
      throw new Error(`unrecorded request at turn ${this.turn + 1}: ${why}`);
    this.turn += 1;
    const toolCalls = (t.calls ?? []).map(([name, args], i) => ({
      id: `t${this.turn}c${i + 1}`,
      name,
      arguments: args,
    }));
    return {
      text: t.text,
      toolCalls,
      stopReason: toolCalls.length ? "tool_calls" : "stop",
      providerStopReason: toolCalls.length ? "tool_calls" : "stop",
      usage: {
        inputTokens: t.tokens[0],
        outputTokens: t.tokens[1],
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model: "recorded",
      droppedSettings: [],
    };
  }
}

const last = (m: Message[]) => m.at(-1)?.content ?? "";
const opening = (m: Message[]) =>
  m.length === 2 ? null : "expected the system prompt and the question";
const has = (needle: string) => (m: Message[]) =>
  m.some((x) => x.content.includes(needle))
    ? null
    : `expected an observation containing ${needle}`;

// EXAMPLE: hand-written turns and token counts; the observations come from the real tools.
export const SCENARIOS: Record<
  string,
  { question: string; budget: Budget; turns: Turn[] }
> = {
  "open P1 issues": {
    question:
      "Which P1 issues are still open, and how bad were their incidents?",
    budget: { maxSteps: 5, maxTokens: 6000, maxErrors: 3 },
    turns: [
      {
        check: opening,
        text: "First I list the open P1 issues.",
        calls: [["list_issues", '{"status":"open","priority":"P1"}']],
        tokens: [620, 40],
      },
      {
        check: has("KES-ISSUE-008"),
        text: "Two issues; I read both incidents at once.",
        calls: [
          ["incident_for_issue", '{"issue_id":"KES-ISSUE-004"}'],
          ["incident_for_issue", '{"issue_id":"KES-ISSUE-008"}'],
        ],
        tokens: [760, 60],
      },
      {
        check: (m) =>
          last(m).includes("KES-INCIDENT-008") &&
          m.some((x) => x.content.includes("KES-INCIDENT-004"))
            ? null
            : "expected both incidents",
        text: "Two P1 issues are open. KES-ISSUE-004 (deleted subject remains in vector search) had SEV2 incident KES-INCIDENT-004: 70 minutes, 284 requests. KES-ISSUE-008 (payment timeout enables a second submit) had SEV2 incident KES-INCIDENT-008: 32 minutes, 568 requests.",
        tokens: [930, 90],
      },
    ],
  },
  "over the token budget": {
    question:
      "Which P1 issues are still open, and how bad were their incidents?",
    budget: { maxSteps: 5, maxTokens: 1000, maxErrors: 3 },
    turns: [
      {
        check: opening,
        text: "First I list the open P1 issues.",
        calls: [["list_issues", '{"status":"open","priority":"P1"}']],
        tokens: [620, 40],
      },
      {
        check: has("KES-ISSUE-008"),
        text: "Two issues; I read both incidents at once.",
        calls: [
          ["incident_for_issue", '{"issue_id":"KES-ISSUE-004"}'],
          ["incident_for_issue", '{"issue_id":"KES-ISSUE-008"}'],
        ],
        tokens: [760, 60],
      },
    ],
  },
  "going in circles": {
    question: "How long was the incident behind KES-ISSUE-003?",
    budget: { maxSteps: 5, maxTokens: 6000, maxErrors: 3 },
    turns: [
      {
        check: opening,
        text: "I read the incident for KES-ISSUE-003.",
        calls: [["incident_for_issue", '{"issue_id":"KES-ISSUE-003"}']],
        tokens: [600, 30],
      },
      {
        check: has("KES-INCIDENT-003"),
        text: "Let me check that again.",
        calls: [["incident_for_issue", '{ "issue_id": "KES-ISSUE-003" }']],
        tokens: [700, 30],
      },
    ],
  },
  "out of steps": {
    question: "For every open or in-progress issue, how bad was its incident?",
    budget: { maxSteps: 2, maxTokens: 6000, maxErrors: 3 },
    turns: [
      {
        check: opening,
        text: "I list the open issues first.",
        calls: [["list_issues", '{"status":"open"}']],
        tokens: [610, 30],
      },
      {
        check: has("KES-ISSUE-004"),
        text: "Now the in-progress ones.",
        calls: [["list_issues", '{"status":"in-progress"}']],
        tokens: [720, 30],
      },
    ],
  },
};
// #endregion recording

// #region react
/**
 * The text protocol ReAct started with: the model writes "Thought:", "Action:" and
 * "Action Input:" lines and your code parses them. Anything after "Observation:"
 * was written by the model, not by a tool, so it is cut off and never trusted.
 */
export function parseReAct(text: string): {
  thought: string;
  action?: string;
  input?: string;
  final?: string;
  cut: boolean;
} {
  const cutAt = text.indexOf("\nObservation:");
  const kept = cutAt >= 0 ? text.slice(0, cutAt) : text;
  const field = (name: string) =>
    kept.match(new RegExp(`^${name}:\\s*(.*)$`, "m"))?.[1]?.trim();
  return {
    thought: field("Thought") ?? "",
    action: field("Action"),
    input: field("Action Input"),
    final: field("Final Answer"),
    cut: cutAt >= 0,
  };
}
// #endregion react

async function providerFor(turns: Turn[]): Promise<Provider> {
  const recorded = new RecordedProvider(turns);
  // Offline, the shared switch is not even loaded, so plain type stripping runs this file.
  if (process.env.LIVE !== "1") return recorded;
  // The shared live switch: Ollama's OpenAI-compatible endpoint, model from LIVE_MODEL.
  // It hands back the recording while a test runner is running, so tests stay offline.
  const switchModule = "../../shared/live/index.ts";
  const live = (await import(
    switchModule
  )) as typeof import("../../shared/live/index.ts");
  return live.providerFromEnv(recorded);
}

export async function main(): Promise<string[]> {
  const out: string[] = [];
  const log = (s: string) => out.push(s);
  for (const [name, s] of Object.entries(SCENARIOS)) {
    log(`== ${name}: ${s.question}`);
    log(
      `budget: ${s.budget.maxSteps} steps, ${s.budget.maxTokens} tokens, ${s.budget.maxErrors} errors`,
    );
    const result = await runAgent(
      await providerFor(s.turns),
      s.question,
      s.budget,
      log,
    );
    log(`answer: ${result.answer}`);
    log("");
  }
  log("== the ReAct text protocol, parsed");
  const reply = [
    "Thought: I need the incident for KES-ISSUE-003.",
    "Action: incident_for_issue",
    'Action Input: {"issue_id":"KES-ISSUE-003"}',
    'Observation: {"minutes": 5}',
    "Final Answer: It lasted 5 minutes.",
  ].join("\n");
  const parsed = parseReAct(reply);
  log(`thought: ${parsed.thought}`);
  log(`action: ${parsed.action} ${parsed.input}`);
  log(
    `model-written observation cut off: ${parsed.cut}; final answer kept: ${parsed.final ?? "none"}`,
  );
  log(
    `the real tool says: ${runTool(parsed.action ?? "", parsed.input ?? "").text}`,
  );
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await main()) console.log(line);
}
