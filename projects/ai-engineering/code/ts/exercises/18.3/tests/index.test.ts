import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  type AgentMessage,
  MockAgentProvider,
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import type * as Ex183 from "../solution/index.ts";

const { GatedAgent } = await load<typeof Ex183>("index");

function setupTestEnvironment() {
  const tools = new ToolRegistry();
  let refundIssued = false;

  const checkBalance: ToolDefinition = {
    name: "check_balance",
    description: "Check user balance",
    parameters: { type: "object" },
    execute: () => ({ balance: 150 }),
  };

  const issueRefund: ToolDefinition<{ amount: number }> = {
    name: "issue_refund",
    description: "Irreversible money refund",
    parameters: {
      type: "object",
      properties: { amount: { type: "number" } },
      required: ["amount"],
    },
    execute: ({ amount }) => {
      refundIssued = true;
      return { status: "success", refunded: amount };
    },
  };

  tools.register(checkBalance);
  tools.register(issueRefund);

  return { tools, wasRefundIssued: () => refundIssued };
}

describe("Exercise 18.3: Human-in-the-Loop Approval Gate", () => {
  it("executes safe tools automatically without pausing", async () => {
    const { tools, wasRefundIssued } = setupTestEnvironment();

    const scripted: AgentMessage[] = [
      {
        role: "assistant",
        content: "Checking balance first.",
        toolCalls: [{ id: "call_1", name: "check_balance", arguments: {} }],
      },
      {
        role: "assistant",
        content: "Your balance is $150.",
      },
    ];

    const provider = new MockAgentProvider(scripted);
    const agent = new GatedAgent({
      tools,
      provider,
      protectedTools: ["issue_refund"],
    });

    const state = await agent.run("What is my balance?");
    expect(state.status).toBe("completed");
    expect(state.finalAnswer).toBe("Your balance is $150.");
    expect(wasRefundIssued()).toBe(false);
  });

  it("pauses execution when a protected tool is invoked", async () => {
    const { tools, wasRefundIssued } = setupTestEnvironment();

    const scripted: AgentMessage[] = [
      {
        role: "assistant",
        content: "Initiating refund of $50.",
        toolCalls: [
          {
            id: "call_refund",
            name: "issue_refund",
            arguments: { amount: 50 },
          },
        ],
      },
    ];

    const provider = new MockAgentProvider(scripted);
    const agent = new GatedAgent({
      tools,
      provider,
      protectedTools: ["issue_refund"],
    });

    const state = await agent.run("Please refund $50.");
    expect(state.status).toBe("paused_for_approval");
    expect(state.pendingApproval?.name).toBe("issue_refund");
    expect(wasRefundIssued()).toBe(false);
  });

  it("resumes and executes tool when human approves", async () => {
    const { tools, wasRefundIssued } = setupTestEnvironment();

    const scripted: AgentMessage[] = [
      {
        role: "assistant",
        content: "Initiating refund of $50.",
        toolCalls: [
          {
            id: "call_refund",
            name: "issue_refund",
            arguments: { amount: 50 },
          },
        ],
      },
      {
        role: "assistant",
        content: "Refund of $50 has been successfully processed.",
      },
    ];

    const provider = new MockAgentProvider(scripted);
    const agent = new GatedAgent({
      tools,
      provider,
      protectedTools: ["issue_refund"],
    });

    const initial = await agent.run("Refund $50.");
    expect(initial.status).toBe("paused_for_approval");
    expect(wasRefundIssued()).toBe(false);

    // Operator approves the action
    const resumed = await agent.resume({ approved: true });
    expect(resumed.status).toBe("completed");
    expect(resumed.finalAnswer).toContain("successfully processed");
    expect(wasRefundIssued()).toBe(true);
  });

  it("informs model of operator rejection and finishes safely without executing tool", async () => {
    const { tools, wasRefundIssued } = setupTestEnvironment();

    const scripted: AgentMessage[] = [
      {
        role: "assistant",
        content: "Attempting refund.",
        toolCalls: [
          {
            id: "call_refund",
            name: "issue_refund",
            arguments: { amount: 50 },
          },
        ],
      },
      {
        role: "assistant",
        content:
          "The refund was rejected by management. I have aborted the transaction.",
      },
    ];

    const provider = new MockAgentProvider(scripted);
    const agent = new GatedAgent({
      tools,
      provider,
      protectedTools: ["issue_refund"],
    });

    await agent.run("Refund $50.");

    // Operator rejects the action
    const resumed = await agent.resume({
      approved: false,
      reason: "Order is outside 30-day window",
    });

    expect(resumed.status).toBe("completed");
    expect(wasRefundIssued()).toBe(false);
    expect(resumed.finalAnswer).toContain("rejected by management");
  });

  it("gives every call of one turn a result, and asks once for each protected one", async () => {
    const { tools } = setupTestEnvironment();
    const dropped: string[] = [];
    tools.register({
      name: "drop_table",
      description: "Irreversible",
      parameters: { type: "object" },
      execute: () => dropped.push("dropped"),
    });
    const provider = new MockAgentProvider([
      {
        role: "assistant",
        content: "Three things at once.",
        toolCalls: [
          { id: "c1", name: "check_balance", arguments: {} },
          { id: "c2", name: "issue_refund", arguments: { amount: 50 } },
          { id: "c3", name: "drop_table", arguments: {} },
        ],
      },
      { role: "assistant", content: "Refunded; the table stays." },
    ]);
    const agent = new GatedAgent({
      tools,
      provider,
      protectedTools: ["issue_refund", "drop_table"],
    });

    expect((await agent.run("Do it all.")).pendingApproval?.id).toBe("c2");
    const second = await agent.resume({ approved: true });
    expect(second.status).toBe("paused_for_approval");
    expect(second.pendingApproval?.id).toBe("c3");
    const done = await agent.resume({ approved: false, reason: "too risky" });

    expect(done.status).toBe("completed");
    expect(dropped).toEqual([]);
    const results = done.messages.filter((m) => m.role === "tool");
    expect(results.map((m) => m.toolResult?.callId).sort()).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
    // The rejection reaches the model as an error with the operator's reason in it.
    const rejected = results.find((m) => m.toolResult?.callId === "c3");
    expect(rejected?.toolResult?.isError).toBe(true);
    expect(rejected?.content).toContain("too risky");
  });
});
