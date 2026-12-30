/** Lab 19 checkpoint tests against the real LangGraph runtime. */

import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { MockAgentProvider } from "../../../shared/agents/index.ts";
import { graphHistory, threadConfig } from "../../../shared/graph/index.ts";
import type * as AgentModule from "../solution/agent.ts";

const agentMod = await load<typeof AgentModule>("agent");

function initial(question: string): AgentModule.LabGraphState {
  return {
    messages: [{ role: "user", content: question }],
    status: "running",
    step: 0,
    maxSteps: 6,
  } as AgentModule.LabGraphState;
}

/** Checkpoint 1: offline execution works from mock recordings only. */
it("Checkpoint 1: executes offline with mock provider", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const provider = new MockAgentProvider(agentMod.SCRIPTED_RESPONSES.readOnly);
  const graph = agentMod.buildLabAgent(provider, checkpointer);

  const finalState = (await graph.invoke(
    initial("How is caching configured?"),
    threadConfig("test-offline-1"),
  )) as AgentModule.LabGraphState;
  expect(finalState.status).toBe("completed");
  expect(finalState.messages).toHaveLength(4);
  expect(
    finalState.messages[finalState.messages.length - 1]?.content,
  ).toContain("two-tier caching");
});

/** Checkpoint 2: real checkpoints capture every node visited. */
it("Checkpoint 2: checkpointer captures all intermediate graph steps", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const provider = new MockAgentProvider(agentMod.SCRIPTED_RESPONSES.readOnly);
  const graph = agentMod.buildLabAgent(provider, checkpointer);

  await graph.invoke(
    initial("Explain caching."),
    threadConfig("test-thread-trace"),
  );
  const history = (await graphHistory(graph, "test-thread-trace")).filter(
    (snap) => (snap.values as AgentModule.LabGraphState).lastNode,
  );

  expect(
    history.map((snap) => (snap.values as AgentModule.LabGraphState).lastNode),
  ).toEqual(["agent", "tools", "agent"]);
  const last = history[history.length - 1] as {
    values: AgentModule.LabGraphState;
  };
  expect(last.values.status).toBe("completed");
});

/** Checkpoint 3: a real LangGraph interrupt pauses on the sensitive tool. */
it("Checkpoint 3: triggers a real interrupt on sensitive draft_ticket tool", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const provider = new MockAgentProvider(
    agentMod.SCRIPTED_RESPONSES.sensitiveApproval,
  );
  const graph = agentMod.buildLabAgent(provider, checkpointer);

  await graph.invoke(
    initial("Create an incident ticket for outage."),
    threadConfig("ticket-thread-1"),
  );
  const snapshot = await graph.getState(threadConfig("ticket-thread-1"));
  const pending = snapshot.tasks[0]?.interrupts?.[0]?.value as
    | { type?: string; call?: { name?: string } }
    | undefined;

  expect(pending?.type).toBe("approval");
  expect(pending?.call?.name).toBe("draft_ticket");
  expect(snapshot.next).toContain("tools");
});

/** Checkpoint 4: resume delivers the supervisor's decision via Command. */
it("Checkpoint 4: resumes from the interrupt after supervisor approval", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const provider = new MockAgentProvider(
    agentMod.SCRIPTED_RESPONSES.sensitiveApproval,
  );
  const graph = agentMod.buildLabAgent(provider, checkpointer);

  await graph.invoke(
    initial("Create an incident ticket."),
    threadConfig("resume-thread-1"),
  );
  const resumed = await agentMod.resumeWithApproval(
    graph,
    "resume-thread-1",
    true,
  );

  expect(resumed.status).toBe("completed");
  expect(resumed.pendingApproval).toBeNull();
  expect(
    resumed.messages.some((m) => m.content.includes("KES-TICKET-8821")),
  ).toBe(true);
});

/** Checkpoint 5: supervisor rejection is delivered through the same seam. */
it("Checkpoint 5: handles human supervisor rejection cleanly", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const provider = new MockAgentProvider([
    ...agentMod.SCRIPTED_RESPONSES.sensitiveApproval.slice(0, 1),
    {
      role: "assistant",
      content: "The action was cancelled per your instructions.",
    },
  ]);
  const graph = agentMod.buildLabAgent(provider, checkpointer);

  await graph.invoke(
    initial("Create an incident ticket."),
    threadConfig("reject-thread-1"),
  );
  const resumed = await agentMod.resumeWithApproval(
    graph,
    "reject-thread-1",
    false,
  );

  expect(resumed.status).toBe("completed");
  expect(resumed.messages.some((m) => m.content.includes("rejected"))).toBe(
    true,
  );
});

/** Checkpoint 6: one checkpointer instance is real durable state across graphs. */
it("Checkpoint 6: checkpointer state survives recompilation", async () => {
  const checkpointer = new agentMod.MemorySaver();
  const first = agentMod.buildLabAgent(
    new MockAgentProvider(agentMod.SCRIPTED_RESPONSES.readOnly),
    checkpointer,
  );
  await first.invoke(initial("Check docs."), threadConfig("pg-thread-100"));

  // A fresh compiled graph over the SAME saver observes the same checkpoints.
  const second = agentMod.buildLabAgent(
    new MockAgentProvider(agentMod.SCRIPTED_RESPONSES.readOnly),
    checkpointer,
  );
  const history = await graphHistory(second, "pg-thread-100");
  expect(history.length).toBeGreaterThanOrEqual(3);
  const last = history[history.length - 1] as {
    values: AgentModule.LabGraphState;
  };
  expect(last.values.status).toBe("completed");
});

/** MUTATION: only the boolean true approves. Text such as "yes" does not. */
it.each([false, "yes", "true", "approved", 1])(
  "MUTATION: a resumed decision of %j rejects the sensitive tool",
  async (decision) => {
    const checkpointer = new agentMod.MemorySaver();
    const provider = new MockAgentProvider([
      ...agentMod.SCRIPTED_RESPONSES.sensitiveApproval.slice(0, 1),
      { role: "assistant", content: "The action was cancelled." },
    ]);
    const graph = agentMod.buildLabAgent(provider, checkpointer);
    await graph.invoke(
      initial("Create an incident ticket."),
      threadConfig("mutation-thread"),
    );
    const resumed = await agentMod.resumeWithApproval(
      graph,
      "mutation-thread",
      // A reply from outside is not typed: it can hold anything.
      decision as boolean,
    );
    expect(
      resumed.messages.some((m) => m.content.includes("KES-TICKET-8821")),
    ).toBe(false);
    expect(resumed.status).toBe("completed");
  },
);
