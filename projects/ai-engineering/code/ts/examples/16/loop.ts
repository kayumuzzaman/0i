/**
 * Chapter 16: the tool loop your code runs (TypeScript track).
 *
 * Three parts, each a region the chapter shows:
 *   tools     - two Kestrel tools over the shipped dataset and one that fails
 *   validate  - checking the arguments a model wrote before anything runs
 *   loop      - the loop: ask, validate, run the calls in parallel, feed every
 *               result (errors too) back, ask again, stop on an answer or a budget
 *
 * The model is a recording. Each recorded turn checks the request it is given
 * and refuses one it was not recorded for, so the loop really has to send the
 * tool results back. No network, key or model is involved.
 * Run: node --experimental-transform-types examples/16/loop.ts (or pnpm exec tsx).
 */

import { readFileSync } from "node:fs";

const KESTREL = new URL("../../../shared/kestrel/", import.meta.url);

function rows(file: string): string[] {
  return readFileSync(new URL(file, KESTREL), "utf-8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("#"));
}

interface Issue {
  id: string;
  title: string;
  status: string;
  priority: string;
}

const ISSUES: Issue[] = rows("issues.jsonl").map((line) => {
  const { id, title, status, priority } = JSON.parse(line) as Issue;
  return { id, title, status, priority };
});

// The incidents file is a CSV whose quoted fields may hold commas.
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

const [header, ...incidentLines] = rows("incidents.csv");
const columns = csvCells(header);
const INCIDENTS = incidentLines.map((line) => {
  const cells = csvCells(line);
  return Object.fromEntries(columns.map((c, i) => [c, cells[i]]));
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// #region tools
type Schema = {
  type: "object";
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  additionalProperties: false;
};

interface Tool {
  name: string;
  description: string;
  parameters: Schema;
  run: (args: Record<string, unknown>) => Promise<unknown>;
}

const TOOLS: Tool[] = [
  {
    name: "search_issues",
    description:
      "Search Kestrel issues by a word in the title. Use it to find issues " +
      "when you do not know the id. Returns at most `limit` matches.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "One word, e.g. invoice" },
        status: {
          type: "string",
          enum: ["open", "in_progress", "resolved", "closed"],
        },
        limit: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["query"],
      additionalProperties: false,
    },
    run: async ({ query, status, limit = 5 }) => {
      const word = String(query).toLowerCase();
      return ISSUES.filter(
        (i) =>
          i.title.toLowerCase().includes(word) &&
          (status === undefined || i.status === status),
      ).slice(0, Number(limit));
    },
  },
  {
    name: "get_incident",
    description:
      "Read one incident by its id, such as KES-INCIDENT-007. Returns its " +
      "severity, duration in minutes and the number of affected requests.",
    parameters: {
      type: "object",
      properties: { incident_id: { type: "string" } },
      required: ["incident_id"],
      additionalProperties: false,
    },
    run: async ({ incident_id }) => {
      await sleep(30); // a slower lookup, so the parallel run shows
      const row = INCIDENTS.find((r) => r.id === incident_id);
      if (!row)
        throw new Error(
          `no incident ${incident_id}; ids look like KES-INCIDENT-001`,
        );
      return {
        id: row.id,
        severity: row.severity,
        duration_minutes: Number(row.duration_minutes),
        affected_requests: Number(row.affected_requests),
      };
    },
  },
  {
    name: "service_status",
    description: "Ask the status API whether a Kestrel service is healthy now.",
    parameters: {
      type: "object",
      properties: { service: { type: "string" } },
      required: ["service"],
      additionalProperties: false,
    },
    run: async ({ service }) => {
      await sleep(10);
      // EXAMPLE: the status API is down in this script, so every call fails.
      throw new Error(
        `status API timed out after 2 s while asking about ${service}; try again later`,
      );
    },
  },
];
// #endregion tools

// #region validate
function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number")
    return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

/** Every reason the arguments do not fit the schema, in a form the model can act on. */
export function checkArguments(tool: Tool, args: unknown): string[] {
  if (typeOf(args) !== "object")
    return [`arguments must be a JSON object, got ${typeOf(args)}`];
  const given = args as Record<string, unknown>;
  const { properties, required } = tool.parameters;
  const problems: string[] = [];
  for (const key of required) {
    if (!(key in given)) problems.push(`"${key}" is required`);
  }
  for (const [key, value] of Object.entries(given)) {
    const spec = properties[key];
    if (!spec) {
      problems.push(
        `unexpected argument "${key}"; allowed: ${Object.keys(properties).join(", ")}`,
      );
      continue;
    }
    const want = spec.type as string;
    const got = typeOf(value);
    if (!(got === want || (want === "number" && got === "integer"))) {
      problems.push(`"${key}" must be ${want}, got ${got}`);
      continue;
    }
    const allowed = spec.enum as unknown[] | undefined;
    if (allowed && !allowed.includes(value)) {
      problems.push(
        `"${key}" must be one of ${allowed.join(", ")}; got ${JSON.stringify(value)}`,
      );
    }
    if (typeof spec.maximum === "number" && (value as number) > spec.maximum) {
      problems.push(`"${key}" must be at most ${spec.maximum}, got ${value}`);
    }
    if (typeof spec.minimum === "number" && (value as number) < spec.minimum) {
      problems.push(`"${key}" must be at least ${spec.minimum}, got ${value}`);
    }
  }
  return problems;
}

export interface Call {
  id: string;
  name: string;
  arguments: string; // the JSON text the model wrote, not yet parsed
}

export interface Result {
  callId: string;
  ok: boolean;
  content: string; // what goes back to the model: the value, or the error
}

/** Run one call. Never throws: every failure becomes a result the model reads. */
export async function runCall(call: Call): Promise<Result> {
  const fail = (why: string): Result => ({
    callId: call.id,
    ok: false,
    content: `error: ${why}`,
  });
  const tool = TOOLS.find((t) => t.name === call.name);
  if (!tool) {
    return fail(
      `no tool called "${call.name}"; available: ${TOOLS.map((t) => t.name).join(", ")}`,
    );
  }
  let args: unknown;
  try {
    args = JSON.parse(call.arguments);
  } catch {
    return fail("arguments are not valid JSON; send one JSON object");
  }
  const problems = checkArguments(tool, args);
  if (problems.length > 0) return fail(`${tool.name}: ${problems.join("; ")}`);
  try {
    const value = await tool.run(args as Record<string, unknown>);
    return { callId: call.id, ok: true, content: JSON.stringify(value) };
  } catch (err) {
    return fail(`${tool.name} failed: ${(err as Error).message}`);
  }
}
// #endregion validate

// #region loop
export interface Message {
  role: "user" | "assistant" | "tool";
  content: string;
  calls?: Call[]; // on an assistant turn that asks for tools
  callId?: string; // on a tool turn: which call this answers
}

export interface Model {
  next(messages: Message[], tools: Tool[]): Promise<Message>;
}

export interface LoopReport {
  answer: string;
  stop: "answered" | "turn_budget";
  modelCalls: number;
  toolCalls: number;
  failedCalls: number;
}

export async function toolLoop(
  model: Model,
  question: string,
  log: (line: string) => void,
  maxTurns = 4,
): Promise<LoopReport> {
  const messages: Message[] = [{ role: "user", content: question }];
  let toolCalls = 0;
  let failedCalls = 0;
  for (let turn = 1; turn <= maxTurns; turn++) {
    const reply = await model.next(messages, TOOLS);
    messages.push(reply);
    const calls = reply.calls ?? [];
    if (calls.length === 0) {
      return {
        answer: reply.content,
        stop: "answered",
        modelCalls: turn,
        toolCalls,
        failedCalls,
      };
    }
    log(
      `turn ${turn}: the model asked for ${calls.length} tool call${calls.length === 1 ? "" : "s"}`,
    );
    const finished: string[] = [];
    // Start every call now; each settles on its own and never throws.
    const results = await Promise.all(
      calls.map(async (call) => {
        const result = await runCall(call);
        finished.push(call.id);
        return result;
      }),
    );
    log(`  finished in this order: ${finished.join(", ")}`);
    // ...but answer them in the order the model asked, one result per call.
    for (const [i, result] of results.entries()) {
      const call = calls[i];
      log(`  ${call.id} ${call.name} ${call.arguments}`);
      log(`    -> ${result.content}`);
      messages.push({
        role: "tool",
        callId: result.callId,
        content: result.content,
      });
      toolCalls += 1;
      if (!result.ok) failedCalls += 1;
    }
  }
  return {
    answer: "I stopped before finishing: the turn budget ran out.",
    stop: "turn_budget",
    modelCalls: maxTurns,
    toolCalls,
    failedCalls,
  };
}
// #endregion loop

// #region recording
interface Turn {
  /** Why the request is not the one recorded, or null when it is. */
  check: (messages: Message[]) => string | null;
  reply: Message;
}

/** Replays recorded turns, but only for the requests they were recorded for. */
export class RecordedModel implements Model {
  private turn = 0;
  private readonly turns: Turn[];
  constructor(turns: Turn[]) {
    this.turns = turns;
  }

  async next(messages: Message[], _tools?: Tool[]): Promise<Message> {
    const recorded = this.turns[this.turn];
    if (!recorded)
      throw new Error("unrecorded request: the recording has no more turns");
    const why = recorded.check(messages);
    if (why)
      throw new Error(`unrecorded request at turn ${this.turn + 1}: ${why}`);
    this.turn += 1;
    return recorded.reply;
  }
}

const resultFor = (messages: Message[], id: string) =>
  messages.find((m) => m.role === "tool" && m.callId === id)?.content;

// EXAMPLE: these turns were written by hand for this book, not captured from a model.
export const RECORDING: Turn[] = [
  {
    check: (m) => (m.length === 1 ? null : "expected only the question"),
    reply: {
      role: "assistant",
      content: "",
      calls: [
        {
          id: "call_1",
          name: "search_issues",
          arguments: '{"query":"invoice","status":"in-progress"}',
        },
        {
          id: "call_2",
          name: "get_incident",
          arguments: '{"incident_id":"KES-INCIDENT-007"}',
        },
        {
          id: "call_3",
          name: "service_status",
          arguments: '{"service":"billing"}',
        },
      ],
    },
  },
  {
    check: (m) => {
      if (!resultFor(m, "call_1")?.includes("must be one of"))
        return "call_1 should come back as an enum error";
      if (!resultFor(m, "call_2")?.includes("4497"))
        return "call_2 should carry the incident";
      if (!resultFor(m, "call_3")?.startsWith("error:"))
        return "call_3 should come back as an error";
      return null;
    },
    reply: {
      role: "assistant",
      content: "",
      calls: [
        {
          id: "call_4",
          name: "search_issues",
          arguments: '{"query":"invoice","status":"in_progress"}',
        },
      ],
    },
  },
  {
    check: (m) =>
      resultFor(m, "call_4")?.includes("KES-ISSUE-005")
        ? null
        : "call_4 should find KES-ISSUE-005",
    reply: {
      role: "assistant",
      content:
        "Yes: KES-ISSUE-005 (Usage invoice appears to count retries, P2) is in progress. " +
        "KES-INCIDENT-007 was SEV3, lasted 379 minutes and affected 4497 requests. " +
        "I could not check the billing service now: the status API timed out.",
    },
  },
];
// #endregion recording

export async function main(): Promise<string[]> {
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);

  log("== 1. checking what the model wrote, before anything runs");
  const probes: [string, Call][] = [
    [
      "unknown tool",
      { id: "p1", name: "delete_issue", arguments: '{"id":"KES-ISSUE-001"}' },
    ],
    [
      "broken JSON",
      { id: "p2", name: "search_issues", arguments: '{"query":"invoice"' },
    ],
    ["missing field", { id: "p3", name: "get_incident", arguments: "{}" }],
    [
      "wrong type",
      {
        id: "p4",
        name: "search_issues",
        arguments: '{"query":"invoice","limit":"3"}',
      },
    ],
    [
      "outside enum",
      {
        id: "p5",
        name: "search_issues",
        arguments: '{"query":"invoice","status":"done"}',
      },
    ],
    [
      "out of range",
      {
        id: "p6",
        name: "search_issues",
        arguments: '{"query":"invoice","limit":50}',
      },
    ],
    [
      "extra field",
      {
        id: "p7",
        name: "get_incident",
        arguments: '{"incident_id":"KES-INCIDENT-007","verbose":true}',
      },
    ],
    [
      "valid",
      {
        id: "p8",
        name: "search_issues",
        arguments: '{"query":"invoice","limit":1}',
      },
    ],
  ];
  for (const [label, call] of probes) {
    const result = await runCall(call);
    log(`${label.padEnd(14)} ${result.content}`);
  }

  log("");
  log("== 2. the loop");
  const model = new RecordedModel(RECORDING);
  const report = await toolLoop(
    model,
    "Is anyone still working on an invoice problem, and how bad was KES-INCIDENT-007? Is billing healthy now?",
    log,
  );
  log(`stop: ${report.stop} after ${report.modelCalls} model calls`);
  log(
    `tool calls: ${report.toolCalls}, of which failed: ${report.failedCalls}`,
  );
  log(`answer: ${report.answer}`);

  log("");
  log("== 3. the same loop when results are not sent back");
  const model2 = new RecordedModel(RECORDING);
  // A bug: the loop "forgets" to include the tool results in the next request.
  const forgetful: Model = {
    next: (messages, tools) =>
      model2.next(
        messages.filter((m) => m.role !== "tool"),
        tools,
      ),
  };
  try {
    await toolLoop(
      forgetful,
      "Is anyone still working on an invoice problem?",
      () => {},
    );
  } catch (err) {
    log((err as Error).message);
  }
  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await main()) console.log(line);
}
