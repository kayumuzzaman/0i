/**
 * Lore Capstone v2 = v1 + an agent loop with real tool execution.
 *
 * The loop: ask the model for its next step, run the tool it names through the shared
 * ToolRegistry, append the result to the transcript and ask again, until the model gives
 * an answer or the step budget runs out. A write tool pauses the loop until a person of
 * the same tenant approves; the approved result goes back to the model and the loop goes
 * on. An approval that is sent twice returns the stored outcome instead of acting twice.
 * Nothing about a turn lives in a shared field: two users can run turns at the same time.
 *
 * Every model call goes through the inherited `service.complete` seam, so it is recorded
 * offline. With LIVE=1 and no provider passed in, the service asks a local model through
 * the book's shared live switch instead (see Run the code).
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
  type ToolResult,
  validateArguments,
} from "../../shared/agents/index.ts";
import { type LiveProvider, liveProvider } from "../../shared/live/index.ts";
import {
  AccessDeniedError,
  type AppOptions,
  type ChatContext,
  type ChatContextInput,
  createApp as createV1App,
  createService as createV1Service,
  jsonBody,
  type LoreProvider,
  type LoreService,
  type LoreSession,
  ownerKey,
  type ProviderRequest,
  type ProviderResponse,
  requireScope,
  retrieverOf,
  type ServiceOptions,
} from "../v1/index.ts";

export * from "../v1/index.ts";

export const VERSION = "v2" as const;
export const V2_CAPABILITIES = [
  "agent.tool-loop",
  "agent.approval",
  "agent.idempotency",
] as const;

/** How many model calls one turn may make before it stops without an answer. */
export const DEFAULT_MAX_STEPS = 4;

export interface AgentTool extends Omit<ToolDefinition, "execute"> {
  requiresApproval: boolean;
  requiredScope?: string;
  /** The session is that of the turn, so a tool can only see what this user may see. */
  execute: (args: Record<string, unknown>, session: LoreSession) => unknown;
}

export interface AgentStep {
  thought: string;
  toolCall?: ToolCall;
  result?: ToolResult;
  finalAnswer?: string;
}

/** What the model decided for one step: a tool call, or the answer. */
export interface AgentPlan {
  thought: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  answer?: string;
  /** The model's reply as it came; it goes back into the transcript verbatim. */
  raw?: string;
  /** Set when the reply could not be read as either; it goes back to the model. */
  error?: string;
}

export type AgentStatus =
  | "completed"
  | "paused_for_approval"
  | "budget_exhausted"
  | "error";

export interface AgentTurn {
  turnId: string;
  status: AgentStatus;
  steps: AgentStep[];
  /** Set when the model gave its answer. */
  answer?: string;
}

export interface TranscriptMessage {
  role: "user" | "assistant";
  content: string;
}

/** The tools the model is told about. The default service offers exactly these two. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: ToolDefinition["parameters"];
}

const SEARCH_DOCS: ToolSpec = {
  name: "search_docs",
  description: "Read-only search of authorised documents",
  parameters: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  },
};

const DRAFT_TICKET: ToolSpec = {
  name: "draft_ticket",
  description: "Write a follow-up ticket (requires approval)",
  parameters: {
    type: "object",
    properties: { title: { type: "string" }, body: { type: "string" } },
    required: ["title", "body"],
  },
};

export const BUILTIN_TOOLS: readonly ToolSpec[] = [SEARCH_DOCS, DRAFT_TICKET];

/** The instructions of every step: the tools, and the one reply format the loop reads. */
export function agentSystemPrompt(tools: readonly ToolSpec[]): string {
  const lines = tools.map(
    (t) =>
      `- ${t.name}: ${t.description}. Arguments: ${JSON.stringify(t.parameters)}`,
  );
  return [
    "You are Lore, Kestrel's knowledge assistant. You may use these tools:",
    ...lines,
    "Reply with one JSON object and nothing else.",
    'To use a tool: {"thought": "...", "tool": "<name>", "arguments": {...}}',
    'To answer: {"thought": "...", "answer": "..."}',
    "Each tool result comes back to you as an Observation. Answer only from them.",
  ].join("\n");
}

/** The request for one step. The transcript holds every earlier reply and observation. */
export const agentPlanRequest = (
  prompt: string,
  tenantId: string,
  transcript: readonly TranscriptMessage[] = [],
  tools: readonly ToolSpec[] = BUILTIN_TOOLS,
): ProviderRequest => ({
  purpose: "agent-plan",
  model: "lore-planner",
  tenantId,
  messages: [
    { role: "system", content: agentSystemPrompt(tools) },
    { role: "user", content: prompt },
    ...transcript,
  ],
});

/** What goes back to the model after step `n`. No random ids: a recording must match. */
export function observation(
  n: number,
  tool: string,
  payload: unknown,
): TranscriptMessage {
  return {
    role: "user",
    content: `Observation ${n} from ${tool}: ${JSON.stringify(payload)}`,
  };
}

/** Read a reply as a plan. Models wrap JSON in prose or code fences, so cut it out. */
export function parsePlan(raw: string): AgentPlan {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start)
    throw new SyntaxError("the reply holds no JSON object");
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new SyntaxError("the reply's JSON does not parse");
  }
  const thought = typeof parsed.thought === "string" ? parsed.thought : "";
  if (typeof parsed.answer === "string") {
    return { thought, answer: parsed.answer, raw };
  }
  if (typeof parsed.tool === "string") {
    const args =
      parsed.arguments && typeof parsed.arguments === "object"
        ? (parsed.arguments as Record<string, unknown>)
        : {};
    return { thought, tool: parsed.tool, arguments: args, raw };
  }
  throw new SyntaxError("the reply is neither a tool call nor an answer");
}

/** One turn while it runs or waits. Kept with its approval, never in a shared field. */
interface TurnState {
  id: string;
  prompt: string;
  session: LoreSession;
  transcript: TranscriptMessage[];
  steps: AgentStep[];
}

/** A write call that waits for a person's decision, or has had it. */
interface ApprovalCase {
  call: ToolCall;
  /** Whose turn it was. Only this tenant may decide, and the tool runs as this user. */
  session: LoreSession;
  decision: "waiting" | "rejected" | "approved";
  /** The key the call was approved with. */
  key?: string;
  /** The paused turn, when the call came from the loop (an MCP call has none). */
  turn?: TurnState;
  /** The reply that asked for the call, for the transcript. */
  raw?: string;
}

/** What an approval answers: the call's own step, and the turn it let go on. */
export interface ApprovalOutcome {
  step: AgentStep;
  turn?: AgentTurn;
}

/** `observation` stays unset while the call runs, or if its outcome was lost. */
interface IdempotencyRecord {
  payloadHash: string;
  observation?: string;
}

export class ApprovalError extends Error {
  override name = "ApprovalError";
  constructor(
    readonly status: 400 | 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

function hashPayload(payload: unknown): string {
  const sortKeys = (_: string, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort())
      : value;
  return createHash("sha256")
    .update(JSON.stringify(payload, sortKeys))
    .digest("hex");
}

/** What a tool result looks like to the model: the value, or the error. */
const payloadOf = (result: ToolResult): unknown =>
  result.isError ? { error: result.error } : result.result;

export class LoreAgentRuntime {
  readonly tools = new Map<string, AgentTool>();
  maxSteps = DEFAULT_MAX_STEPS;
  private readonly approvals = new Map<string, ApprovalCase>();
  private readonly idempotency = new Map<string, IdempotencyRecord>();
  private readonly lastResults = new Map<string, string[]>();

  constructor(private readonly service: LoreService) {}

  registerTool(tool: AgentTool): this {
    this.tools.set(tool.name, tool);
    return this;
  }

  /** What the model is told about, in the order the tools were registered. */
  toolSpecs(): ToolSpec[] {
    return [...this.tools.values()].map(
      ({ name, description, parameters }) => ({
        name,
        description,
        parameters,
      }),
    );
  }

  /** Run one call through the shared registry, bound to the user of the turn. */
  private execute(call: ToolCall, session: LoreSession): Promise<ToolResult> {
    const registry = new ToolRegistry();
    const tool = this.tools.get(call.name);
    if (tool) {
      registry.register({
        ...tool,
        execute: (args: Record<string, unknown>) => tool.execute(args, session),
      });
    }
    return registry.execute(call);
  }

  /** What the last approved call of this user returned; later chats may use it. */
  lastResultsFor(session: LoreSession): string[] {
    const key = ownerKey(session.tenantId, session.userId);
    return this.lastResults.get(key) ?? [];
  }

  /** One model call: the next step, read from the reply. No canned answer. */
  async plan(
    prompt: string,
    session: LoreSession,
    transcript: readonly TranscriptMessage[] = [],
  ): Promise<AgentPlan> {
    const request = agentPlanRequest(
      prompt,
      session.tenantId,
      transcript,
      this.toolSpecs(),
    );
    const response = await this.service.complete(request, session);
    const raw = response.tokens.join("");
    try {
      return parsePlan(raw);
    } catch (error) {
      // A reply the loop cannot read is the model's mistake too: it is told, not crashed.
      return { thought: "", raw, error: (error as Error).message };
    }
  }

  /** Check a call against its tool and the user's scopes. Nothing runs here. */
  private prepare(
    name: string,
    args: Record<string, unknown>,
    session: LoreSession,
  ): ToolCall {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`unknown tool ${name}`);
    const validation = validateArguments(tool.parameters, args);
    if (!validation.valid) throw new Error(validation.errors.join("; "));
    if (tool.requiredScope) {
      this.service.assertScope(session, tool.requiredScope);
    }
    return { id: `call_${randomUUID()}`, name, arguments: args };
  }

  /** Queue a write call. It runs when a person of the same tenant approves it. */
  requestApproval(
    name: string,
    args: Record<string, unknown>,
    session: LoreSession,
  ): ToolCall {
    const call = this.prepare(name, args, session);
    this.approvals.set(call.id, { call, session, decision: "waiting" });
    return call;
  }

  async runTurn(prompt: string, session: LoreSession): Promise<AgentTurn> {
    const state: TurnState = {
      id: `turn_${randomUUID()}`,
      prompt,
      session,
      transcript: [],
      steps: [],
    };
    return this.loop(state);
  }

  /** Put a step's reply and its observation into the transcript the model sees next. */
  private remember(
    state: TurnState,
    raw: string,
    tool: string,
    payload: unknown,
  ) {
    state.transcript.push(
      { role: "assistant", content: raw },
      observation(state.steps.length, tool, payload),
    );
  }

  private finish(
    state: TurnState,
    status: AgentStatus,
    answer?: string,
  ): AgentTurn {
    return { turnId: state.id, status, steps: state.steps, answer };
  }

  // #region loop
  /** Ask, act, observe, ask again: until an answer, a pause or the end of the budget. */
  private async loop(state: TurnState): Promise<AgentTurn> {
    try {
      while (state.steps.length < this.maxSteps) {
        const decided = await this.plan(
          state.prompt,
          state.session,
          state.transcript,
        );
        const raw = decided.raw ?? JSON.stringify(decided);
        if (decided.error !== undefined) {
          const unread: ToolResult = {
            callId: "",
            name: "loop",
            result: null,
            error: decided.error,
            isError: true,
          };
          state.steps.push({ thought: "", result: unread });
          this.remember(state, raw, "loop", payloadOf(unread));
          continue;
        }
        if (decided.answer !== undefined) {
          state.steps.push({
            thought: decided.thought,
            finalAnswer: decided.answer,
          });
          return this.finish(state, "completed", decided.answer);
        }
        const name = decided.tool ?? "";
        const args = decided.arguments ?? {};
        let call: ToolCall;
        try {
          call = this.prepare(name, args, state.session);
        } catch (error) {
          if (error instanceof AccessDeniedError) throw error;
          // A wrong call is the model's mistake to fix: it sees the error and tries again.
          const message = (error as Error).message;
          const failed: ToolResult = {
            callId: "",
            name,
            result: null,
            error: message,
            isError: true,
          };
          state.steps.push({
            thought: decided.thought,
            toolCall: { id: "", name, arguments: args },
            result: failed,
          });
          this.remember(state, raw, name, payloadOf(failed));
          continue;
        }
        if (this.tools.get(name)?.requiresApproval) {
          this.approvals.set(call.id, {
            call,
            session: state.session,
            decision: "waiting",
            turn: state,
            raw,
          });
          state.steps.push({ thought: decided.thought, toolCall: call });
          return this.finish(state, "paused_for_approval");
        }
        const result = await this.execute(call, state.session);
        state.steps.push({ thought: decided.thought, toolCall: call, result });
        this.remember(state, raw, name, payloadOf(result));
      }
      return this.finish(state, "budget_exhausted");
    } catch (error) {
      // A refusal keeps its HTTP status; any other failure ends the turn as an error.
      if (error instanceof AccessDeniedError) throw error;
      state.steps.push({
        thought: (error as Error).message,
        finalAnswer: "error",
      });
      return this.finish(state, "error");
    }
  }
  // #endregion loop

  async resolveApproval(
    callId: string,
    approved: boolean,
    approver: LoreSession,
    idempotencyKey?: string,
  ): Promise<ApprovalOutcome> {
    const found = this.approvals.get(callId);
    // The same answer for an unknown call and for a call of another tenant.
    if (!found || found.session.tenantId !== approver.tenantId) {
      throw new ApprovalError(409, `no pending approval matching ${callId}`);
    }
    const { call, session } = found;
    const owner = ownerKey(session.tenantId, session.userId);
    if (!approved) {
      if (found.decision !== "waiting") {
        throw new ApprovalError(409, `the call was already ${found.decision}`);
      }
      found.decision = "rejected";
      this.lastResults.set(owner, []);
      const step: AgentStep = { thought: "Operator rejected the tool call." };
      // The model is told, and may answer without the write.
      const turn = await this.resume(found, {
        rejected: "the operator said no",
      });
      return { step, turn };
    }

    if (!idempotencyKey) {
      throw new ApprovalError(400, "an approval needs an idempotencyKey");
    }
    // Two tenants may choose the same key.
    const key = JSON.stringify([session.tenantId, idempotencyKey]);
    const repeated = found.decision === "approved" && found.key === key;
    if (found.decision !== "waiting" && !repeated) {
      throw new ApprovalError(409, `the call was already ${found.decision}`);
    }
    const approve = () => Object.assign(found, { decision: "approved", key });
    const outcome = await this.executeIdempotent(
      key,
      [call.id, call.name, call.arguments],
      async (): Promise<ApprovalOutcome> => {
        // Before the tool runs, so that a second key cannot start it again.
        approve();
        const result = await this.execute(call, session);
        this.lastResults.set(
          owner,
          result.result ? [JSON.stringify(result.result)] : [],
        );
        const step: AgentStep = {
          thought: "Operator approved the tool call.",
          result,
        };
        const turn = await this.resume(found, payloadOf(result), result);
        return turn ? { step, turn } : { step };
      },
    );
    approve();
    return outcome;
  }

  /** Give the outcome of a decided call back to the model, and let the turn go on. */
  private async resume(
    found: ApprovalCase,
    payload: unknown,
    result?: ToolResult,
  ): Promise<AgentTurn | undefined> {
    const state = found.turn;
    if (!state) return undefined;
    const last = state.steps[state.steps.length - 1];
    if (last && result) last.result = result;
    this.remember(state, found.raw ?? "", found.call.name, payload);
    return this.loop(state);
  }

  /** Act once per key. A key that comes back with another payload is refused. */
  async executeIdempotent<T>(
    key: string,
    payload: unknown,
    action: () => Promise<T>,
  ): Promise<T> {
    const payloadHash = hashPayload(payload);
    const record = this.idempotency.get(key);
    if (record) {
      if (record.payloadHash !== payloadHash) {
        throw new ApprovalError(422, "key was used with a different payload");
      }
      if (record.observation === undefined) {
        throw new ApprovalError(409, "still running, or its result was lost");
      }
      return JSON.parse(record.observation) as T;
    }
    // Claim the key before acting, so that a second request cannot act as well.
    this.idempotency.set(key, { payloadHash });
    const value = await action();
    const observation = JSON.stringify(value);
    this.idempotency.set(key, { payloadHash, observation });
    return value;
  }
}

/**
 * The capstone's seam over the book's shared live switch (`code/ts/shared/live`): with
 * LIVE=1 it asks a local model through an OpenAI-compatible endpoint (Ollama by default).
 * The switch ignores LIVE=1 while a test runner runs, so the checkpoints stay recorded.
 */
export class LiveLoreProvider implements LoreProvider {
  constructor(private readonly live: LiveProvider) {}

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const result = await this.live.chat(request.messages);
    return {
      provider: this.live.id,
      model: result.model,
      tokens: [result.text],
      usage: {
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      },
      // A model on your own machine keeps nothing.
      retained: false,
    };
  }
}

export const agentOf = (service: LoreService): LoreAgentRuntime =>
  service.state.agent as LoreAgentRuntime;

export function createService(options: ServiceOptions = {}): LoreService {
  // Offline by default: the recorded seam. LIVE=1 with no provider asks a local model.
  const live = options.provider ? null : liveProvider();
  const service = createV1Service(
    live ? { ...options, provider: new LiveLoreProvider(live) } : options,
  );
  service.capabilities.push(...V2_CAPABILITIES);
  service.scopes.push("agent:run", "agent:approve");
  const agent = new LoreAgentRuntime(service);
  agent.registerTool({
    ...SEARCH_DOCS,
    requiresApproval: false,
    execute: (args, session) =>
      retrieverOf(service)
        .retrieve(
          String(args.query ?? ""),
          session.tenantId,
          session.accessGroups,
        )
        .map((r) => r.docId),
  });
  agent.registerTool({
    ...DRAFT_TICKET,
    requiresApproval: true,
    execute: (args) => `ticket:${String(args.title)}`,
  });
  service.state.agent = agent;
  service.chatContext = async (
    input: ChatContextInput,
  ): Promise<ChatContext> => {
    // v1 retrieval still runs; what this user's last approved tool call returned is added
    // to the base context and does not replace it.
    const base = await createV1Context(service, input);
    const extra = agent.lastResultsFor(input.session);
    return {
      context: extra.length
        ? `${base.context ?? ""}\n${extra.join("\n")}`
        : base.context,
      citations: base.citations,
      personal: extra.length > 0,
    };
  };
  return service;
}

async function createV1Context(
  service: LoreService,
  input: ChatContextInput,
): Promise<ChatContext> {
  const results = retrieverOf(service).retrieve(
    input.prompt,
    input.tenantId,
    input.session.accessGroups,
  );
  const grounded = retrieverOf(service).synthesizeWithCitations(results);
  return {
    context: results.length ? grounded.answer : undefined,
    citations: grounded.citations,
  };
}

export function createApp(options: AppOptions): ReturnType<typeof createV1App> {
  return createV1App({
    service: options.service,
    extend(app, svc) {
      app.post("/agent/turn", requireScope(svc, "agent:run"), async (c) => {
        const session = c.get("session");
        const body = await jsonBody<{ prompt?: string }>(c);
        if (typeof body.prompt !== "string") {
          return c.json({ error: "prompt must be a string" }, 400);
        }
        const turn = await agentOf(svc).runTurn(body.prompt, session);
        return c.json(turn);
      });
      app.post(
        "/agent/approve",
        requireScope(svc, "agent:approve"),
        async (c) => {
          const body = await jsonBody<{
            callId?: string;
            approved?: boolean;
            idempotencyKey?: string;
          }>(c);
          if (!body.callId || typeof body.approved !== "boolean") {
            return c.json({ error: "callId and approved are required" }, 400);
          }
          try {
            const outcome = await agentOf(svc).resolveApproval(
              body.callId,
              body.approved,
              c.get("session"),
              body.idempotencyKey,
            );
            return c.json(outcome);
          } catch (error) {
            if (!(error instanceof ApprovalError)) throw error;
            return c.json({ error: error.message }, error.status);
          }
        },
      );
      options.extend?.(app, svc);
    },
  });
}
