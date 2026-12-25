/**
 * Lore Capstone v2 = v1 + an agent loop with real tool execution.
 *
 * Planning comes from the inherited recorded-provider seam; tool calls go through the
 * shared ToolRegistry. Write tools pause until a person of the same tenant approves, and
 * an approval that is sent twice returns the stored observation instead of acting twice.
 * Nothing about a turn lives in a shared field: two users can run turns at the same time.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
  type ToolResult,
  validateArguments,
} from "../../shared/agents/index.ts";
import {
  AccessDeniedError,
  type AppOptions,
  type ChatContext,
  type ChatContextInput,
  createApp as createV1App,
  createService as createV1Service,
  type LoreService,
  type LoreSession,
  ownerKey,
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

export interface AgentPlan {
  tool: string;
  arguments: Record<string, unknown>;
  thought: string;
}

export interface AgentTurn {
  status: "completed" | "paused_for_approval" | "error";
  steps: AgentStep[];
}

export const agentPlanRequest = (prompt: string, tenantId: string) => ({
  purpose: "agent-plan",
  model: "lore-planner",
  tenantId,
  messages: [{ role: "user" as const, content: prompt }],
});

/** A write call that waits for a person's decision, or has had it. */
interface ApprovalCase {
  call: ToolCall;
  /** Whose turn it was. Only this tenant may decide, and the tool runs as this user. */
  session: LoreSession;
  decision: "waiting" | "rejected" | "approved";
  /** The key the call was approved with. */
  key?: string;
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

export class LoreAgentRuntime {
  readonly tools = new Map<string, AgentTool>();
  private readonly approvals = new Map<string, ApprovalCase>();
  private readonly idempotency = new Map<string, IdempotencyRecord>();
  private readonly lastResults = new Map<string, string[]>();

  constructor(private readonly service: LoreService) {}

  registerTool(tool: AgentTool): this {
    this.tools.set(tool.name, tool);
    return this;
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

  /** The plan is a recorded provider completion, parsed as JSON. No canned answer. */
  async plan(prompt: string, session: LoreSession): Promise<AgentPlan> {
    const response = await this.service.complete(
      agentPlanRequest(prompt, session.tenantId),
      session,
    );
    const parsed = JSON.parse(response.tokens.join("")) as Partial<AgentPlan>;
    if (typeof parsed.tool !== "string" || !parsed.arguments) {
      throw new Error("recorded plan is not a tool call");
    }
    return {
      tool: parsed.tool,
      arguments: parsed.arguments as Record<string, unknown>,
      thought: parsed.thought ?? "",
    };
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

  async runTurn(
    prompt: string,
    session: LoreSession,
    plan?: AgentPlan,
  ): Promise<AgentTurn> {
    try {
      const decided = plan ?? (await this.plan(prompt, session));
      const { thought, tool: name, arguments: args } = decided;
      if (this.tools.get(name)?.requiresApproval) {
        const toolCall = this.requestApproval(name, args, session);
        return {
          status: "paused_for_approval",
          steps: [{ thought, toolCall }],
        };
      }
      const call = this.prepare(name, args, session);
      const result = await this.execute(call, session);
      return {
        status: result.isError ? "error" : "completed",
        steps: [{ thought, toolCall: call, result }],
      };
    } catch (error) {
      // A refusal keeps its HTTP status; any other failure ends the turn as an error.
      if (error instanceof AccessDeniedError) throw error;
      const thought = (error as Error).message;
      return { status: "error", steps: [{ thought, finalAnswer: "error" }] };
    }
  }

  async resolveApproval(
    callId: string,
    approved: boolean,
    approver: LoreSession,
    idempotencyKey?: string,
  ): Promise<AgentStep> {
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
      return { thought: "Operator rejected the tool call." };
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
    const result = await this.executeIdempotent(
      key,
      [call.name, call.arguments],
      () => {
        // Before the tool runs, so that a second key cannot start it again.
        approve();
        return this.execute(call, session);
      },
    );
    approve();
    this.lastResults.set(
      owner,
      result.result ? [JSON.stringify(result.result)] : [],
    );
    return { thought: "Operator approved the tool call.", result };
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

export const agentOf = (service: LoreService): LoreAgentRuntime =>
  service.state.agent as LoreAgentRuntime;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV1Service(options);
  service.capabilities.push(...V2_CAPABILITIES);
  service.scopes.push("agent:run", "agent:approve");
  const agent = new LoreAgentRuntime(service);
  agent.registerTool({
    name: "search_docs",
    description: "Read-only search of authorised documents",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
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
    name: "draft_ticket",
    description: "Write a follow-up ticket (requires approval)",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        body: { type: "string" },
      },
      required: ["title", "body"],
    },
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
        const body = await c.req.json<{ prompt?: string }>();
        if (typeof body.prompt !== "string") {
          return c.json({ error: "prompt must be a string" }, 400);
        }
        const turn = await agentOf(svc).runTurn(body.prompt, session);
        return c.json({ status: turn.status, steps: turn.steps });
      });
      app.post(
        "/agent/approve",
        requireScope(svc, "agent:approve"),
        async (c) => {
          const body = await c.req.json<{
            callId?: string;
            approved?: boolean;
            idempotencyKey?: string;
          }>();
          if (!body.callId || typeof body.approved !== "boolean") {
            return c.json({ error: "callId and approved are required" }, 400);
          }
          try {
            const step = await agentOf(svc).resolveApproval(
              body.callId,
              body.approved,
              c.get("session"),
              body.idempotencyKey,
            );
            return c.json({ step });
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
