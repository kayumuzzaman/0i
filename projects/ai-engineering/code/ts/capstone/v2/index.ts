/**
 * Lore Capstone v2 = v1 + an agent loop with real tool execution.
 *
 * Planning comes from the inherited recorded-provider seam; tool calls go through the
 * shared ToolRegistry. Write tools pause for approval and are idempotent by key.
 */
import {
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
  type ToolResult,
  validateArguments,
} from "../../shared/agents/index.ts";
import {
  type AppOptions,
  type ChatContext,
  type ChatContextInput,
  createApp as createV1App,
  createService as createV1Service,
  type LoreService,
  type LoreSession,
  providerKey,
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

export interface AgentTool extends ToolDefinition {
  requiresApproval: boolean;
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

export class LoreAgentRuntime {
  readonly tools: ToolRegistry;
  private readonly idempotency = new Map<string, string>();
  status: "idle" | "running" | "paused_for_approval" | "completed" | "error" =
    "idle";
  pending: { callId: string; call: ToolCall; tool: AgentTool } | null = null;
  steps: AgentStep[] = [];

  constructor(
    private readonly service: LoreService,
    tools?: ToolRegistry,
  ) {
    this.tools = tools ?? new ToolRegistry();
  }

  registerTool(tool: AgentTool): this {
    this.tools.register(tool);
    return this;
  }

  /** The plan is a recorded provider completion, parsed as JSON. No canned answer. */
  async plan(prompt: string, tenantId: string): Promise<AgentPlan> {
    const response = await this.service.complete(
      agentPlanRequest(prompt, tenantId),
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

  async runTurn(
    prompt: string,
    session: LoreSession,
    plan?: AgentPlan,
  ): Promise<AgentTurn> {
    this.status = "running";
    this.steps = [];
    this.pending = null;
    try {
      const decided = plan ?? (await this.plan(prompt, session.tenantId));
      const tool = this.tools.get(decided.tool) as AgentTool | undefined;
      if (!tool) throw new Error(`unknown tool ${decided.tool}`);
      const validation = validateArguments(tool.parameters, decided.arguments);
      if (!validation.valid) throw new Error(validation.errors.join("; "));
      const call: ToolCall = {
        id: `call_${providerKey(agentPlanRequest(prompt, session.tenantId))}`,
        name: tool.name,
        arguments: decided.arguments,
      };
      const scope = String(
        (tool as ToolDefinition & { requiredScope?: unknown }).requiredScope ??
          "",
      );
      if (scope) this.service.assertScope(session, scope);
      if (tool.requiresApproval) {
        this.status = "paused_for_approval";
        this.pending = { callId: call.id, call, tool };
        this.steps.push({ thought: decided.thought, toolCall: call });
        return { status: this.status, steps: this.steps };
      }
      const result = await this.tools.execute(call);
      this.steps.push({ thought: decided.thought, toolCall: call, result });
      this.status = result.isError ? "error" : "completed";
      return { status: this.status, steps: this.steps };
    } catch (error) {
      this.status = "error";
      this.steps.push({
        thought: (error as Error).message,
        finalAnswer: "error",
      });
      return { status: "error", steps: this.steps };
    }
  }

  async resolveApproval(
    callId: string,
    approved: boolean,
    idempotencyKey?: string,
  ): Promise<AgentStep> {
    if (!this.pending || this.pending.callId !== callId) {
      throw new Error(`no pending approval matching ${callId}`);
    }
    const { call } = this.pending;
    this.pending = null;
    this.status = "completed";
    if (!approved) {
      const step: AgentStep = { thought: "Operator rejected the tool call." };
      this.steps.push(step);
      return step;
    }
    const result = idempotencyKey
      ? await this.executeIdempotent(idempotencyKey, () =>
          this.tools.execute(call),
        )
      : await this.tools.execute(call);
    const step: AgentStep = {
      thought: "Operator approved the tool call.",
      result,
    };
    this.steps.push(step);
    return step;
  }

  async executeIdempotent<T>(
    key: string,
    action: () => Promise<T>,
  ): Promise<T> {
    const cached = this.idempotency.get(key);
    if (cached !== undefined) return JSON.parse(cached) as T;
    const value = await action();
    this.idempotency.set(key, JSON.stringify(value));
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
    execute: (args) =>
      retrieverOf(service)
        .retrieve(
          String(args.query ?? ""),
          (service.state.lastSession as LoreSession).tenantId,
          (service.state.lastSession as LoreSession).accessGroups,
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
    // v1 retrieval still runs; the agent's approved tool results are appended by the
    // HTTP route below through `lastToolResults` rather than replacing the base context.
    const base = await createV1Context(service, input);
    const extra = service.state.lastToolResults as string[] | undefined;
    return {
      context: extra?.length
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
        svc.state.lastSession = session;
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
              body.idempotencyKey,
            );
            svc.state.lastToolResults = step.result?.result
              ? [JSON.stringify(step.result.result)]
              : [];
            return c.json({ step });
          } catch (error) {
            return c.json({ error: (error as Error).message }, 409);
          }
        },
      );
      options.extend?.(app, svc);
    },
  });
}
