/**
 * Shared Agent & Tool Layer (TypeScript track).
 *
 * Provides core contracts, safe tool execution harness, parameter validation,
 * error trapping, parallel execution, and deterministic offline mock provider.
 */

export interface ToolDefinition<
  TArgs extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown,
> {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties?: Record<string, unknown>;
    required?: readonly string[];
    [key: string]: unknown;
  };
  execute: (args: TArgs) => Promise<TResult> | TResult;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown> | string;
}

export interface ToolResult {
  callId: string;
  /** The tool's name when the caller knows it; Responses output items do not. */
  name?: string;
  result?: unknown;
  error?: string;
  isError: boolean;
}

export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface AgentMessage {
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolResult?: ToolResult;
  thinking?: string;
  /**
   * Opaque provider items that must be sent back unchanged on the next turn.
   *
   * The OpenAI Responses API returns a `reasoning` item with a tool call in
   * some models; the guide requires sending those items back with the tool
   * result. This field carries them, so the provider-neutral history does not
   * lose them when a response comes back through the converter below.
   */
  reasoningItems?: ResponsesItem[];
}

export type AgentStatus =
  | "running"
  | "completed"
  | "budget_exceeded"
  | "paused_for_approval"
  | "error";

export interface AgentState {
  messages: AgentMessage[];
  step: number;
  maxSteps: number;
  status: AgentStatus;
  pendingApproval?: ToolCall;
  totalCost?: number;
}

/**
 * Validates arguments against a simplified JSON Schema definition.
 */
export function validateArguments(
  schema: ToolDefinition["parameters"],
  args: Record<string, unknown>,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (schema.required) {
    for (const key of schema.required) {
      if (args[key] === undefined || args[key] === null) {
        errors.push(`Missing required parameter: "${key}"`);
      }
    }
  }

  if (schema.properties) {
    for (const [key, prop] of Object.entries(schema.properties)) {
      const val = args[key];
      if (val === undefined || val === null) continue;

      const propObj = prop as Record<string, unknown>;
      const expectedType = propObj.type;

      if (expectedType === "string" && typeof val !== "string") {
        errors.push(`Parameter "${key}" must be a string, got ${typeof val}`);
      } else if (
        expectedType === "number" &&
        (typeof val !== "number" || Number.isNaN(val))
      ) {
        errors.push(`Parameter "${key}" must be a number, got ${typeof val}`);
      } else if (
        expectedType === "integer" &&
        (!Number.isInteger(val) || typeof val !== "number")
      ) {
        errors.push(`Parameter "${key}" must be an integer, got ${typeof val}`);
      } else if (expectedType === "boolean" && typeof val !== "boolean") {
        errors.push(`Parameter "${key}" must be a boolean, got ${typeof val}`);
      } else if (expectedType === "array" && !Array.isArray(val)) {
        errors.push(`Parameter "${key}" must be an array, got ${typeof val}`);
      } else if (
        expectedType === "object" &&
        (typeof val !== "object" || Array.isArray(val) || val === null)
      ) {
        errors.push(`Parameter "${key}" must be an object, got ${typeof val}`);
      }

      if (Array.isArray(propObj.enum) && !propObj.enum.includes(val)) {
        errors.push(
          `Parameter "${key}" value "${String(val)}" not in allowed enum: [${propObj.enum.join(", ")}]`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * ToolRegistry manages tool registrations and safe invocation with argument
 * validation and error trapping.
 */
export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register<TArgs extends Record<string, unknown>, TResult>(
    tool: ToolDefinition<TArgs, TResult>,
  ): this {
    this.tools.set(tool.name, tool as unknown as ToolDefinition);
    return this;
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  /**
   * Safely execute a single tool call with JSON parsing and parameter validation.
   * Never throws: errors are encapsulated in ToolResult with isError: true.
   */
  async execute(call: ToolCall): Promise<ToolResult> {
    const tool = this.tools.get(call.name);
    if (!tool) {
      return {
        callId: call.id,
        name: call.name,
        error: `Tool "${call.name}" not found. Registered tools: [${Array.from(this.tools.keys()).join(", ")}]`,
        isError: true,
      };
    }

    let parsedArgs: Record<string, unknown>;
    if (typeof call.arguments === "string") {
      try {
        parsedArgs = JSON.parse(call.arguments) as Record<string, unknown>;
      } catch (err) {
        return {
          callId: call.id,
          name: call.name,
          error: `Failed to parse tool arguments as JSON: ${err instanceof Error ? err.message : String(err)}`,
          isError: true,
        };
      }
    } else {
      parsedArgs = call.arguments || {};
    }
    // null, a number or a list is valid JSON too, but it holds no named arguments.
    if (
      typeof parsedArgs !== "object" ||
      parsedArgs === null ||
      Array.isArray(parsedArgs)
    ) {
      return {
        callId: call.id,
        name: call.name,
        error: "Tool arguments must be a JSON object",
        isError: true,
      };
    }

    const validation = validateArguments(tool.parameters, parsedArgs);
    if (!validation.valid) {
      return {
        callId: call.id,
        name: call.name,
        error: `Validation error for tool "${call.name}": ${validation.errors.join("; ")}`,
        isError: true,
      };
    }

    try {
      const result = await tool.execute(parsedArgs);
      return {
        callId: call.id,
        name: call.name,
        result,
        isError: false,
      };
    } catch (err) {
      return {
        callId: call.id,
        name: call.name,
        error: `Error executing tool "${call.name}": ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      };
    }
  }

  /**
   * Safely execute multiple tool calls in parallel. Promise.all is safe here:
   * `execute` never rejects, so one failure cannot lose the other results.
   */
  async executeParallel(calls: readonly ToolCall[]): Promise<ToolResult[]> {
    return Promise.all(calls.map((call) => this.execute(call)));
  }
}

/**
 * Format converter for OpenAI API tools.
 */
// biome-ignore lint/suspicious/noExplicitAny: Tools can have arbitrary arg/result types
export function toOpenAITools(tools: readonly ToolDefinition<any, any>[]) {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

/**
 * Format converter for Anthropic Claude API tools.
 */
// biome-ignore lint/suspicious/noExplicitAny: Tools can have arbitrary arg/result types
export function toAnthropicTools(tools: readonly ToolDefinition<any, any>[]) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters,
  }));
}

/* -------------------------------------------------------------------------
 * OpenAI Responses API converters.
 *
 * `toOpenAITools` above emits the *Chat Completions* shape: `type: "function"`
 * with a nested `function` object. The Responses API uses a **flat** tool
 * (`type`, `name`, `description`, `parameters`, `strict`), returns
 * `function_call` items and takes results back as `function_call_output`
 * items. The two are not interchangeable, so each conversion has its own
 * function. Nothing here calls the network; these are pure wire-shape mappers.
 * ---------------------------------------------------------------------- */

/** A flat function tool in the Responses API's `tools` array. */
export type ResponsesTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: boolean;
};

/**
 * An item on the Responses API's `input`/`output` array.
 *
 * The item types this module knows about are `message`, `function_call`,
 * `function_call_output` and `reasoning`. Unknown item types are kept opaque
 * and passed back unchanged, because a future provider feature must not be
 * silently dropped from a conversation history.
 */
export type ResponsesItem = { type: string } & Record<string, unknown>;

/** Convert the shared tools to the flat Responses shape. */
export function toResponsesTools(
  tools: readonly ToolDefinition[],
  options: { strict?: boolean } = {},
): ResponsesTool[] {
  return tools.map((tool) => ({
    type: "function",
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    strict: options.strict ?? false,
  }));
}

/** A model's tool call as a Responses `function_call` output item. */
export function toResponsesFunctionCall(call: ToolCall): ResponsesItem {
  return {
    type: "function_call",
    call_id: call.id,
    name: call.name,
    arguments:
      typeof call.arguments === "string"
        ? call.arguments
        : JSON.stringify(call.arguments),
  };
}

/**
 * A tool result as a Responses `function_call_output` input item.
 *
 * The `output` is a string, as the API expects. A string result is passed
 * through; anything else is JSON-encoded. An error result becomes its error
 * text, so the model can see why the call failed.
 */
export function toResponsesFunctionCallOutput(
  result: ToolResult,
): ResponsesItem {
  const output =
    result.error != null
      ? result.error
      : typeof result.result === "string"
        ? result.result
        : result.result === undefined
          ? ""
          : JSON.stringify(result.result);
  return {
    type: "function_call_output",
    call_id: result.callId ?? "",
    output,
  };
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** A message's text. The API returns it in parts; an input message may be a plain string. */
function messageText(content: unknown): string {
  if (!Array.isArray(content)) return text(content) ?? "";
  return content
    .map((part) => text((part as { text?: unknown } | null)?.text) ?? "")
    .join("");
}

/**
 * Convert provider-neutral messages to Responses input items.
 *
 * Each message's `reasoningItems` are emitted **before** its text and tool
 * calls, which is the order the API returns them in. That is how a reasoning
 * item produced alongside a tool call survives the trip back to the model.
 */
export function toResponsesItems(
  messages: readonly AgentMessage[],
): ResponsesItem[] {
  const items: ResponsesItem[] = [];
  for (const message of messages) {
    for (const item of message.reasoningItems ?? []) items.push(item);
    const hasCall =
      (message.toolCalls?.length ?? 0) > 0 || message.toolResult !== undefined;
    const hasReasoning = (message.reasoningItems?.length ?? 0) > 0;
    if (
      message.role !== "tool" &&
      message.content !== undefined &&
      (message.content.length > 0 || (!hasCall && !hasReasoning))
    ) {
      items.push({
        type: "message",
        role: message.role,
        content: message.content,
      });
    }
    for (const call of message.toolCalls ?? []) {
      items.push(toResponsesFunctionCall(call));
    }
    if (message.toolResult !== undefined) {
      items.push(toResponsesFunctionCallOutput(message.toolResult));
    }
  }
  return items;
}

/**
 * Convert Responses output items back to provider-neutral messages.
 *
 * Reasoning items (and any other item type the converter does not translate)
 * are kept verbatim on the assistant message's `reasoningItems`, so a
 * subsequent {@link toResponsesItems} round trip preserves them. This is the
 * counterpart of the API guide's "append the full output to the next input"
 * rule, applied to the book's neutral history.
 */
export function fromResponsesItems(
  items: readonly ResponsesItem[],
): AgentMessage[] {
  const messages: AgentMessage[] = [];
  let reasoning: ResponsesItem[] = [];
  let calls: ToolCall[] = [];
  let content = "";

  const flush = (): void => {
    if (reasoning.length === 0 && calls.length === 0 && content.length === 0) {
      return;
    }
    messages.push({
      role: "assistant",
      content,
      ...(calls.length > 0 ? { toolCalls: calls } : {}),
      ...(reasoning.length > 0 ? { reasoningItems: reasoning } : {}),
    });
    reasoning = [];
    calls = [];
    content = "";
  };

  for (const item of items) {
    if (item.type === "reasoning" || item.type !== "function_call_output") {
      if (item.type === "function_call") {
        const id = text(item.call_id);
        const name = text(item.name);
        if (id !== undefined && name !== undefined) {
          calls.push({
            id,
            name,
            arguments: text(item.arguments) ?? "{}",
          });
        }
      } else if (item.type === "message") {
        flush();
        const role = text(item.role);
        const body = messageText(item.content);
        if (role === "assistant") {
          content = body;
        } else {
          messages.push({
            role: role === "system" ? "system" : "user",
            content: body,
          });
        }
      } else {
        // `reasoning` and any unknown item type stay opaque.
        reasoning.push(item);
      }
      continue;
    }

    flush();
    const callId = text(item.call_id) ?? "";
    const output = text(item.output) ?? "";
    messages.push({
      role: "tool",
      content: "",
      toolResult: { callId, result: output, isError: false },
    });
  }
  flush();
  return messages;
}

/**
 * Deterministic MockProvider for testing multi-turn agent loops offline.
 */
export class MockAgentProvider {
  private turnIndex = 0;
  private responses: AgentMessage[];

  constructor(responses: AgentMessage[]) {
    this.responses = [...responses];
  }

  async generateNext(_history: readonly AgentMessage[]): Promise<AgentMessage> {
    if (this.turnIndex >= this.responses.length) {
      return {
        role: "assistant",
        content: `End of scripted responses after ${this.turnIndex} turns.`,
      };
    }
    const response = this.responses[this.turnIndex];
    this.turnIndex += 1;
    return response;
  }

  reset(): void {
    this.turnIndex = 0;
  }
}
