import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V2Module from "../../v2/index.ts";
import {
  authHeader,
  capabilities,
  prepare,
  response,
  TENANT,
} from "../_harness.ts";

const v2 = await load<typeof V2Module>("index");

const planResponse = (tool: string, args: Record<string, unknown>) =>
  response([JSON.stringify({ tool, arguments: args, thought: "use a tool" })], {
    model: "lore-planner",
  });

describe("Capstone v2 = v1 + recorded agent loop", () => {
  it("keeps v0/v1 capabilities and adds the agent loop", async () => {
    const { app } = await prepare(v2 as never, { prompt: "x", tokens: ["y"] });
    const list = await capabilities(app);
    expect(list).toEqual(
      expect.arrayContaining([
        "rag.citations",
        "agent.tool-loop",
        "agent.approval",
        "agent.idempotency",
      ]),
    );
  });

  it("executes a read tool planned by the recorded provider", async () => {
    const plan = v2.agentPlanRequest("find runbook", TENANT);
    const { app, token } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: plan,
          response: planResponse("search_docs", { query: "runbook" }),
        },
      ],
      setup: (service) =>
        (
          service.state.retriever as V2Module.LoreKnowledgeRetriever
        ).addDocument({
          id: "doc_1",
          tenantId: TENANT,
          title: "Runbook",
          content: "runbook steps",
          confidentiality: "public",
        }),
    });
    const res = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "find runbook" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      steps: Array<{ result?: { result?: unknown } }>;
    };
    expect(body.status).toBe("completed");
    expect(body.steps[0]?.result?.result).toEqual(["doc_1"]);
  });

  it("pauses a write tool for approval and executes it only after approval", async () => {
    const plan = v2.agentPlanRequest("draft it", TENANT);
    const { app, token, service } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: plan,
          response: planResponse("draft_ticket", {
            title: "Follow up",
            body: "Details",
          }),
        },
      ],
    });
    let executions = 0;
    const agent = service.state.agent as V2Module.LoreAgentRuntime;
    const tool = agent.tools.get("draft_ticket") as {
      execute: (args: Record<string, unknown>) => string;
    };
    const original = tool.execute;
    tool.execute = (args) => {
      executions++;
      return original(args);
    };

    const turn = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "draft it" }),
    });
    const pending = (await turn.json()) as {
      status: string;
      steps: Array<{ toolCall?: { id: string } }>;
    };
    expect(pending.status).toBe("paused_for_approval");
    expect(executions).toBe(0);
    const callId = pending.steps[0]?.toolCall?.id as string;

    const deniedApproval = await app.request("/agent/approve", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ callId, approved: false }),
    });
    expect(deniedApproval.status).toBe(200);
    expect(executions).toBe(0);

    await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "draft it" }),
    });
    const second = (await (
      await app.request("/agent/turn", {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "draft it" }),
      })
    ).json()) as { steps: Array<{ toolCall?: { id: string } }> };
    const secondId = second.steps[0]?.toolCall?.id as string;
    const approved = await app.request("/agent/approve", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        callId: secondId,
        approved: true,
        idempotencyKey: "idem-1",
      }),
    });
    expect(approved.status).toBe(200);
    expect(executions).toBe(1);

    const idempotent = service.state.agent as {
      executeIdempotent: (
        key: string,
        action: () => Promise<number>,
      ) => Promise<number>;
    };
    let calls = 0;
    const action = async () => ++calls;
    expect(await idempotent.executeIdempotent("k", action)).toBe(1);
    expect(await idempotent.executeIdempotent("k", action)).toBe(1);
    expect(calls).toBe(1);
  });

  it("rejects a plan that fails shared argument validation", async () => {
    const plan = v2.agentPlanRequest("bad", TENANT);
    const { app, token } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [{ request: plan, response: planResponse("search_docs", {}) }],
    });
    const res = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "bad" }),
    });
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("error");
  });
});
