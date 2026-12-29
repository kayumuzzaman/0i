import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fromResponsesItems,
  MockAgentProvider,
  type ToolDefinition,
  ToolRegistry,
  toAnthropicTools,
  toOpenAITools,
  toResponsesFunctionCall,
  toResponsesFunctionCallOutput,
  toResponsesItems,
  toResponsesTools,
  validateArguments,
} from "./agents.ts";

describe("validateArguments", () => {
  const schema = {
    type: "object" as const,
    properties: {
      query: { type: "string" },
      limit: { type: "integer" },
      enabled: { type: "boolean" },
      category: { type: "string", enum: ["incident", "ticket"] },
    },
    required: ["query"],
  };

  it("passes for valid arguments", () => {
    const res = validateArguments(schema, {
      query: "auth timeout",
      limit: 10,
      enabled: true,
      category: "incident",
    });
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("fails when required parameter is missing", () => {
    const res = validateArguments(schema, { limit: 5 });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain('Missing required parameter: "query"');
  });

  it("fails when type is incorrect", () => {
    const res = validateArguments(schema, {
      query: 123 as unknown as string,
      limit: "five" as unknown as number,
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBe(2);
  });

  it("fails when enum value is invalid", () => {
    const res = validateArguments(schema, {
      query: "auth error",
      category: "billing",
    });
    expect(res.valid).toBe(false);
    expect(res.errors[0]).toContain("not in allowed enum");
  });
});

describe("ToolRegistry", () => {
  it("registers and executes a tool with string JSON arguments", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "add",
      description: "Adds two numbers",
      parameters: {
        type: "object",
        properties: { a: { type: "number" }, b: { type: "number" } },
        required: ["a", "b"],
      },
      execute: ({ a, b }: { a: number; b: number }) => a + b,
    });

    expect(registry.has("add")).toBe(true);

    const res = await registry.execute({
      id: "call_1",
      name: "add",
      arguments: '{"a": 10, "b": 25}',
    });

    expect(res.isError).toBe(false);
    expect(res.result).toBe(35);
  });

  it("traps runtime errors safely into ToolResult", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "failing_tool",
      description: "Always throws",
      parameters: { type: "object" },
      execute: () => {
        throw new Error("Database connection timed out");
      },
    });

    const res = await registry.execute({
      id: "call_2",
      name: "failing_tool",
      arguments: {},
    });

    expect(res.isError).toBe(true);
    expect(res.error).toContain("Database connection timed out");
  });

  it("returns error for unknown tool", async () => {
    const registry = new ToolRegistry();
    const res = await registry.execute({
      id: "call_unknown",
      name: "nonexistent",
      arguments: {},
    });
    expect(res.isError).toBe(true);
    expect(res.error).toContain('Tool "nonexistent" not found');
  });

  it("executes multiple tool calls in parallel", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "echo",
      description: "Echoes input",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
      },
      execute: ({ text }: { text: string }) => text.toUpperCase(),
    });

    const calls = [
      { id: "c1", name: "echo", arguments: { text: "hello" } },
      { id: "c2", name: "echo", arguments: { text: "world" } },
    ];

    const results = await registry.executeParallel(calls);
    expect(results.length).toBe(2);
    expect(results[0].result).toBe("HELLO");
    expect(results[1].result).toBe("WORLD");
  });
});

describe("Format Converters", () => {
  const tool = {
    name: "lookup",
    description: "Lookup a record",
    parameters: {
      type: "object" as const,
      properties: { id: { type: "string" } },
    },
    execute: () => ({}),
  };

  it("converts to OpenAI format", () => {
    const openAiTools = toOpenAITools([tool]);
    expect(openAiTools[0].type).toBe("function");
    expect(openAiTools[0].function.name).toBe("lookup");
  });

  it("converts to Anthropic format", () => {
    const anthropicTools = toAnthropicTools([tool]);
    expect(anthropicTools[0].name).toBe("lookup");
    expect(anthropicTools[0].input_schema).toEqual(tool.parameters);
  });
});

describe("Responses API converters", () => {
  const tool = {
    name: "lookup",
    description: "Lookup a record",
    parameters: {
      type: "object" as const,
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    execute: () => ({}),
  };

  it("emits a flat tool with an explicit strict flag", () => {
    expect(toResponsesTools([tool])).toEqual([
      {
        type: "function",
        name: "lookup",
        description: "Lookup a record",
        parameters: tool.parameters,
        strict: false,
      },
    ]);
    expect(toResponsesTools([tool], { strict: true })[0]?.strict).toBe(true);
    // The Chat Completions converter must keep its nested shape.
    expect(toOpenAITools([tool])[0]?.function.name).toBe("lookup");
  });

  it("converts a tool call and a tool result to the two item types", () => {
    expect(
      toResponsesFunctionCall({
        id: "call_1",
        name: "lookup",
        arguments: '{"id":"KES-1"}',
      }),
    ).toEqual({
      type: "function_call",
      call_id: "call_1",
      name: "lookup",
      arguments: '{"id":"KES-1"}',
    });
    expect(
      JSON.parse(
        String(
          toResponsesFunctionCall({
            id: "call_2",
            name: "lookup",
            arguments: { id: "KES-1" },
          }).arguments,
        ),
      ),
    ).toEqual({ id: "KES-1" });

    expect(
      toResponsesFunctionCallOutput({
        callId: "call_1",
        name: "lookup",
        result: "found",
        isError: false,
      }),
    ).toEqual({
      type: "function_call_output",
      call_id: "call_1",
      output: "found",
    });
    expect(
      toResponsesFunctionCallOutput({
        callId: "call_2",
        result: undefined,
        error: "Tool failed",
        isError: true,
      }).output,
    ).toBe("Tool failed");
  });

  it("round-trips reasoning items with the tool call and result", () => {
    const reasoning = {
      type: "reasoning",
      id: "rs_1",
      summary: [{ type: "summary_text", text: "Checking access." }],
    };
    const items = [
      { type: "message", role: "user", content: "Find the incident." },
      reasoning,
      {
        type: "function_call",
        call_id: "call_1",
        name: "lookup",
        arguments: '{"id":"KES-1"}',
      },
      {
        type: "function_call_output",
        call_id: "call_1",
        output: "found",
      },
      { type: "message", role: "assistant", content: "Done." },
    ];

    const messages = fromResponsesItems(items);
    expect(messages[1]?.reasoningItems).toEqual([reasoning]);
    expect(messages[1]?.toolCalls).toEqual([
      { id: "call_1", name: "lookup", arguments: '{"id":"KES-1"}' },
    ]);
    expect(messages[2]?.toolResult?.callId).toBe("call_1");
    expect(toResponsesItems(messages)).toEqual(items);
  });

  it("matches the shared cross-language wire-shape fixture", () => {
    // The Python suite reads the same file and asserts the same values, so the
    // two tracks cannot drift to different tool or item shapes.
    const fixture = JSON.parse(
      readFileSync(new URL("responses-parity.json", import.meta.url), "utf8"),
    ) as {
      tool: Record<string, unknown>;
      responsesTool: Record<string, unknown>;
      toolCall: Parameters<typeof toResponsesFunctionCall>[0];
      functionCallItem: Record<string, unknown>;
      toolResult: Parameters<typeof toResponsesFunctionCallOutput>[0];
      functionCallOutputItem: Record<string, unknown>;
      historyItems: Parameters<typeof fromResponsesItems>[0];
    };
    const asTool = {
      name: String(fixture.tool.name),
      description: String(fixture.tool.description),
      parameters: fixture.tool.parameters as ToolDefinition["parameters"],
      execute: () => ({}),
    };
    expect(toResponsesTools([asTool])[0]).toEqual(fixture.responsesTool);
    expect(toResponsesFunctionCall(fixture.toolCall)).toEqual(
      fixture.functionCallItem,
    );
    expect(toResponsesFunctionCallOutput(fixture.toolResult)).toEqual(
      fixture.functionCallOutputItem,
    );
    expect(toResponsesItems(fromResponsesItems(fixture.historyItems))).toEqual(
      fixture.historyItems,
    );
  });
});

describe("What a real API returns", () => {
  it("joins the text parts of a Responses message", () => {
    const messages = fromResponsesItems([
      {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: "Well?" }],
      },
      {
        type: "message",
        role: "assistant",
        content: [
          { type: "output_text", text: "It is " },
          { type: "output_text", text: "fixed." },
        ],
      },
    ]);
    expect(messages.map((m) => m.content)).toEqual(["Well?", "It is fixed."]);
  });

  it("answers arguments that are JSON but not an object with an error result", async () => {
    const registry = new ToolRegistry().register({
      name: "ping",
      description: "Answers",
      parameters: { type: "object", required: ["host"] },
      execute: () => "pong",
    });
    const calls = ["null", "5", "[]", '"x"', '{"host":"a"}'].map((args, n) => ({
      id: `c${n}`,
      name: "ping",
      arguments: args,
    }));
    const results = await registry.executeParallel(calls);
    expect(results.map((r) => r.isError)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("MockAgentProvider", () => {
  it("iterates through scripted multi-turn responses", async () => {
    const provider = new MockAgentProvider([
      {
        role: "assistant",
        content: "I will call the search tool.",
        toolCalls: [
          { id: "call_1", name: "search", arguments: { query: "outage" } },
        ],
      },
      {
        role: "assistant",
        content: "Based on search results, the outage is resolved.",
      },
    ]);

    const step1 = await provider.generateNext([]);
    expect(step1.toolCalls?.length).toBe(1);

    const step2 = await provider.generateNext([]);
    expect(step2.content).toContain("outage is resolved");

    const step3 = await provider.generateNext([]);
    expect(step3.content).toContain("End of scripted responses");
  });
});
