import { describe, expect, it } from "vitest";
import {
  functionCall,
  RecordedResponsesProvider,
  type RecordedTurn,
  reactScript,
} from "../../../examples/18/recorded.ts";
import { load } from "../../../scripts/target.ts";
import {
  type AgentMessage,
  MockAgentProvider,
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import type * as AgentModule from "../solution/agent.ts";

const { ReActAgent } = await load<typeof AgentModule>("agent");

function createTestRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  const lookupOrder: ToolDefinition<{ orderId: string }> = {
    name: "lookup_order",
    description: "Look up order status and total by ID",
    parameters: {
      type: "object",
      properties: {
        orderId: { type: "string" },
      },
      required: ["orderId"],
    },
    execute: ({ orderId }) => {
      if (orderId === "ORD-901") {
        return { orderId: "ORD-901", status: "returned", total: 250 };
      }
      return { error: `Order ${orderId} not found` };
    },
  };

  const calculateDiscount: ToolDefinition<{ amount: number; rate: number }> = {
    name: "calculate_discount",
    description: "Calculate refund amount given amount and discount rate",
    parameters: {
      type: "object",
      properties: {
        amount: { type: "number" },
        rate: { type: "number" },
      },
      required: ["amount", "rate"],
    },
    execute: ({ amount, rate }) => ({
      amount,
      rate,
      discount: amount * rate,
      net: amount * (1 - rate),
    }),
  };

  const failingTool: ToolDefinition = {
    name: "failing_tool",
    description: "A tool that throws an error",
    parameters: { type: "object" },
    execute: () => {
      throw new Error("Internal hardware failure");
    },
  };

  registry.register(lookupOrder);
  registry.register(calculateDiscount);
  registry.register(failingTool);
  return registry;
}

describe("Lab 18: ReAct Agent from Scratch", () => {
  it("runs offline from mock recordings and achieves final answer", async () => {
    const registry = createTestRegistry();

    const scriptedResponses: AgentMessage[] = [
      {
        role: "assistant",
        content: "I need to check the order status first.",
        thinking: "Let's look up order ORD-901.",
        toolCalls: [
          {
            id: "call_1",
            name: "lookup_order",
            arguments: { orderId: "ORD-901" },
          },
        ],
      },
      {
        role: "assistant",
        content:
          "The order total is $250. Now I calculate the 20% restocking fee.",
        thinking: "Calculate net refund for $250 with rate 0.20.",
        toolCalls: [
          {
            id: "call_2",
            name: "calculate_discount",
            arguments: { amount: 250, rate: 0.2 },
          },
        ],
      },
      {
        role: "assistant",
        content:
          "Order ORD-901 is eligible for refund. The 20% restocking fee is $50, resulting in a net refund of $200.",
        thinking: "The calculation completed. Formulating the final answer.",
      },
    ];

    const provider = new MockAgentProvider(scriptedResponses);
    const agent = new ReActAgent({
      tools: registry,
      provider,
      maxSteps: 5,
    });

    const result = await agent.run(
      "Calculate refund for ORD-901 with 20% fee.",
    );

    expect(result.status).toBe("completed");
    expect(result.steps.length).toBe(3);
    expect(result.finalAnswer).toContain("$200");
    expect(result.steps[0]?.thought).toBe("Let's look up order ORD-901.");
    // The explicit plan / reflect phases use the provider's recorded thinking.
    expect(result.plan).toBe("Let's look up order ORD-901.");
    expect(result.reflections.map((r) => r.note)).toEqual([
      "Calculate net refund for $250 with rate 0.20.",
      "The calculation completed. Formulating the final answer.",
    ]);
    expect(result.steps[0]?.plan).toBe(result.plan);
    expect(result.steps[1]?.reflection).toBe(result.reflections[0]?.note);
    expect(result.steps[0]?.observations?.[0]?.isError).toBe(false);
    expect(result.steps[1]?.observations?.[0]?.result).toEqual({
      amount: 250,
      rate: 0.2,
      discount: 50,
      net: 200,
    });
  });

  it("handles tool errors gracefully through observation messages", async () => {
    const registry = createTestRegistry();

    const scriptedResponses: AgentMessage[] = [
      {
        role: "assistant",
        content: "Attempting to call failing tool.",
        thinking: "This tool might fail.",
        toolCalls: [
          {
            id: "call_fail",
            name: "failing_tool",
            arguments: {},
          },
        ],
      },
      {
        role: "assistant",
        content: "I observed the tool error and recovered safely.",
        thinking: "The tool failed, so I provide a fallback answer.",
      },
    ];

    const provider = new MockAgentProvider(scriptedResponses);
    const agent = new ReActAgent({
      tools: registry,
      provider,
      maxSteps: 5,
    });

    const result = await agent.run("Run failing tool task.");
    expect(result.status).toBe("completed");
    expect(result.steps[0]?.observations?.[0]?.isError).toBe(true);
    expect(result.steps[0]?.observations?.[0]?.error).toContain(
      "Internal hardware failure",
    );
    expect(result.finalAnswer).toContain("recovered safely");
  });

  it("stops and reports budget_exceeded when maxSteps is hit", async () => {
    const registry = createTestRegistry();

    // A provider that keeps generating tool calls forever
    const infiniteCalls: AgentMessage[] = Array.from(
      { length: 10 },
      (_, i) => ({
        role: "assistant",
        content: `Loop step ${i + 1}`,
        thinking: `Still looping on step ${i + 1}`,
        toolCalls: [
          {
            id: `call_${i}`,
            name: "lookup_order",
            arguments: { orderId: "ORD-901" },
          },
        ],
      }),
    );

    const provider = new MockAgentProvider(infiniteCalls);
    const agent = new ReActAgent({
      tools: registry,
      provider,
      maxSteps: 3,
    });

    const result = await agent.run("Loop forever task.");
    expect(result.status).toBe("budget_exceeded");
    expect(result.totalSteps).toBe(3);
    expect(result.finalAnswer).toContain("maximum steps (3) exceeded");
  });

  it("gold answers never leak into prompts or initial messages", async () => {
    const registry = createTestRegistry();
    const goldAnswer = "SECRET_GOLD_ANSWER_VALUE_12345";

    const scriptedResponses: AgentMessage[] = [
      {
        role: "assistant",
        content: `Here is the conclusion: ${goldAnswer}`,
        thinking: "Revealing final answer.",
      },
    ];

    const provider = new MockAgentProvider(scriptedResponses);
    const agent = new ReActAgent({
      tools: registry,
      provider,
      maxSteps: 5,
    });

    const result = await agent.run("What is the secret answer?");
    // System message and user message must NOT contain goldAnswer
    const initialMessages = result.messages.slice(0, 2);
    for (const msg of initialMessages) {
      expect(msg.content).not.toContain(goldAnswer);
    }
    // Only assistant message has it
    expect(result.finalAnswer).toContain(goldAnswer);
  });
});

describe("Lab 18: recorded provider, budgets and cycle detection", () => {
  const diskTool: ToolDefinition<{ partition: string }> = {
    name: "get_disk_usage",
    description: "Disk usage",
    parameters: {
      type: "object",
      properties: { partition: { type: "string" } },
      required: ["partition"],
    },
    execute: ({ partition }) => ({ partition, availableGb: 120 }),
  };

  it("executes recorded tool calls and captures recorded reflections", async () => {
    const registry = new ToolRegistry().register(diskTool);
    const provider = new RecordedResponsesProvider(reactScript);
    const agent = new ReActAgent({
      tools: registry,
      provider,
      recordedTools: [diskTool as ToolDefinition],
      maxSteps: 5,
    });

    const result = await agent.run("Check /data");
    expect(result.status).toBe("completed");
    expect(result.plan).toContain("inspect the disk usage");
    expect(result.reflections.map((r) => r.note)).toEqual([
      "Disk usage on /data is 76% (120 GB free of 500 GB). Checking largest directories.",
      "The largest consumers are /data/logs (180 GB) and /data/backups (120 GB).",
    ]);
    expect(result.steps[0]?.observations?.[0]?.result).toEqual({
      partition: "/data",
      availableGb: 120,
    });
    expect(result.budget.inputTokens).toBe(120 + 220 + 320);
    expect(result.budget.totalTokens).toBe(120 + 220 + 320 + 40 + 45 + 60);
    expect(provider.calls).toHaveLength(3);
  });

  it("detects a periodic tool cycle when enabled", async () => {
    const repeated = (id: string): RecordedTurn => ({
      output: [functionCall("get_disk_usage", id, { partition: "/data" })],
      inputTokens: 10,
      outputTokens: 5,
    });
    const provider = new RecordedResponsesProvider([
      repeated("c1"),
      repeated("c2"),
      repeated("c3"),
    ]);
    const agent = new ReActAgent({
      tools: new ToolRegistry().register(diskTool),
      provider,
      recordedTools: [diskTool as ToolDefinition],
      maxSteps: 5,
      detectCycles: true,
    });
    const result = await agent.run("Loop");
    expect(result.status).toBe("cycle_detected");
    expect(result.cycle?.cycleLength).toBe(1);
    // Step 1 executed; the repeated call on step 2 was stopped before execution.
    expect(result.steps).toHaveLength(1);
  });

  it("enforces a real token budget from recorded usage", async () => {
    const provider = new RecordedResponsesProvider(reactScript);
    const agent = new ReActAgent({
      tools: new ToolRegistry().register(diskTool),
      provider,
      recordedTools: [diskTool as ToolDefinition],
      maxSteps: 5,
      maxTokens: 400,
    });
    const result = await agent.run("Check /data");
    expect(result.status).toBe("budget_exceeded");
    expect(result.budget.totalTokens).toBeGreaterThanOrEqual(400);
    expect(result.budget.exceededReason).toContain("Token limit reached");
    // The second reply passes the limit, so its tools never run.
    expect(result.totalSteps).toBe(2);
    expect(result.messages.filter((m) => m.role === "tool")).toHaveLength(1);
  });

  it("starts every run with a fresh budget", async () => {
    const twice = [...reactScript, ...reactScript];
    const agent = new ReActAgent({
      tools: new ToolRegistry().register(diskTool),
      provider: new RecordedResponsesProvider(twice),
      recordedTools: [diskTool as ToolDefinition],
      maxSteps: 5,
      maxTokens: 1000,
    });
    const first = await agent.run("Check /data");
    const second = await agent.run("Check /data");
    expect(second.status).toBe("completed");
    expect(second.budget).toEqual(first.budget);
  });

  it("survives arguments that are not valid JSON with cycle detection on", async () => {
    const provider = new MockAgentProvider([
      {
        role: "assistant",
        content: "",
        toolCalls: [
          { id: "c1", name: "get_disk_usage", arguments: '{"partition":' },
        ],
      },
      { role: "assistant", content: "I could not read the disk." },
    ]);
    const agent = new ReActAgent({
      tools: new ToolRegistry().register(diskTool),
      provider,
      maxSteps: 5,
      detectCycles: true,
    });
    const result = await agent.run("Check /data");
    expect(result.status).toBe("completed");
    expect(result.steps[0]?.observations?.[0]?.isError).toBe(true);
  });
});
