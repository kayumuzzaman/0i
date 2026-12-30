import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V2Module from "../../v2/index.ts";
import {
  authHeader,
  capabilities,
  NOW,
  type Prepared,
  prepare,
  response,
  sessionFor,
  TENANT,
} from "../_harness.ts";

const v2 = await load<typeof V2Module>("index");
const agentOf = (service: Prepared["service"]) =>
  service.state.agent as V2Module.LoreAgentRuntime;

const planText = (tool: string, args: Record<string, unknown>) =>
  JSON.stringify({ thought: "use a tool", tool, arguments: args });
const planResponse = (tool: string, args: Record<string, unknown>) =>
  response([planText(tool, args)], { model: "lore-planner" });
const answerResponse = (answer: string) =>
  response([JSON.stringify({ thought: "done", answer })], {
    model: "lore-planner",
  });
/** The request of the step after one tool call: the reply and its observation added. */
const nextRequest = (prompt: string, steps: Array<[string, string, unknown]>) =>
  v2.agentPlanRequest(
    prompt,
    TENANT,
    steps.flatMap(([reply, tool, payload], i) => [
      { role: "assistant" as const, content: reply },
      v2.observation(i + 1, tool, payload),
    ]),
  );

describe("Capstone v2 = v1 + an agent loop", () => {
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
        {
          request: nextRequest("find runbook", [
            [
              planText("search_docs", { query: "runbook" }),
              "search_docs",
              ["doc_1"],
            ],
          ]),
          response: answerResponse("See doc_1."),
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
      answer?: string;
      steps: Array<{ result?: { result?: unknown }; finalAnswer?: string }>;
    };
    // Two model calls: the tool result went back to the model, which then answered.
    expect(body.status).toBe("completed");
    expect(body.steps[0]?.result?.result).toEqual(["doc_1"]);
    expect(body.steps[1]?.finalAnswer).toBe("See doc_1.");
    expect(body.answer).toBe("See doc_1.");
  });

  it("gives a failed call back to the model, which corrects it", async () => {
    const bad = planText("search_docs", {});
    const good = planText("search_docs", { query: "runbook" });
    const error = { error: 'Missing required parameter: "query"' };
    const { app, token } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: v2.agentPlanRequest("look", TENANT),
          response: planResponse("search_docs", {}),
        },
        {
          request: nextRequest("look", [[bad, "search_docs", error]]),
          response: planResponse("search_docs", { query: "runbook" }),
        },
        {
          request: nextRequest("look", [
            [bad, "search_docs", error],
            [good, "search_docs", []],
          ]),
          response: answerResponse("Nothing found."),
        },
      ],
    });
    const res = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "look" }),
    });
    const body = (await res.json()) as {
      status: string;
      steps: Array<{ result?: { isError?: boolean; error?: string } }>;
    };
    expect(body.status).toBe("completed");
    expect(body.steps[0]?.result).toMatchObject({
      isError: true,
      error: error.error,
    });
    expect(body.steps[1]?.result?.isError).toBe(false);
  });

  it("gives a reply that is not JSON back to the model", async () => {
    const chatty = "Sure! I will look that up for you.";
    const error = { error: "the reply holds no JSON object" };
    const { app, token } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: v2.agentPlanRequest("look", TENANT),
          response: response([chatty], { model: "lore-planner" }),
        },
        {
          request: nextRequest("look", [[chatty, "loop", error]]),
          response: answerResponse("Nothing found."),
        },
      ],
    });
    const res = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "look" }),
    });
    const body = (await res.json()) as {
      status: string;
      answer?: string;
      steps: Array<{ result?: { error?: string } }>;
    };
    expect(body.status).toBe("completed");
    expect(body.steps[0]?.result?.error).toBe(error.error);
    expect(body.answer).toBe("Nothing found.");
  });

  it("stops at the step budget when the model never answers", async () => {
    const { app, token, service } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const agent = agentOf(service);
    let calls = 0;
    agent.plan = async () => {
      calls++;
      return {
        thought: "again",
        tool: "search_docs",
        arguments: { query: "q" },
      };
    };
    agent.maxSteps = 3;
    const res = await app.request("/agent/turn", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "loop" }),
    });
    const body = (await res.json()) as { status: string; steps: unknown[] };
    expect(body.status).toBe("budget_exhausted");
    expect(body.steps).toHaveLength(3);
    expect(calls).toBe(3);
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
        {
          request: nextRequest("draft it", [
            [
              planText("draft_ticket", { title: "Follow up", body: "Details" }),
              "draft_ticket",
              "ticket:Follow up",
            ],
          ]),
          response: answerResponse("Filed ticket:Follow up."),
        },
      ],
    });
    let executions = 0;
    const agent = service.state.agent as V2Module.LoreAgentRuntime;
    const tool = agent.tools.get("draft_ticket") as V2Module.AgentTool;
    const original = tool.execute;
    tool.execute = (args, session) => {
      executions++;
      return original(args, session);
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
    // The approved result went back to the model, and the paused turn finished.
    const outcome = (await approved.json()) as {
      turn?: { status: string; answer?: string; steps: unknown[] };
    };
    expect(outcome.turn?.status).toBe("completed");
    expect(outcome.turn?.answer).toBe("Filed ticket:Follow up.");
    expect(outcome.turn?.steps).toHaveLength(2);

    const idempotent = service.state.agent as {
      executeIdempotent: (
        key: string,
        payload: unknown,
        action: () => Promise<number>,
      ) => Promise<number>;
    };
    let calls = 0;
    const action = async () => ++calls;
    const payload = { title: "a", body: "b" };
    expect(await idempotent.executeIdempotent("k", payload, action)).toBe(1);
    // The order of the fields does not make it another payload.
    const same = { body: "b", title: "a" };
    expect(await idempotent.executeIdempotent("k", same, action)).toBe(1);
    expect(calls).toBe(1);
  });

  describe("approvals", () => {
    const tickets = ["ticket one", "ticket two"];
    const setup = () =>
      prepare(v2 as never, {
        prompt: "x",
        tokens: ["y"],
        extra: tickets.map((title) => ({
          request: v2.agentPlanRequest(title, TENANT),
          response: planResponse("draft_ticket", { title, body: "Details" }),
        })),
      });
    const post = async (
      { app }: Prepared,
      credential: string,
      path: string,
      body: Record<string, unknown>,
    ) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          ...authHeader(credential),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        error?: string;
        step?: { result?: { result?: unknown } };
        steps?: Array<{ toolCall?: { id: string } }>;
        answer?: string;
      };
      return { status: res.status, ...json };
    };
    const propose = async (prepared: Prepared, prompt: string) => {
      const turn = await post(prepared, prepared.token, "/agent/turn", {
        prompt,
      });
      return turn.steps?.[0]?.toolCall?.id as string;
    };

    it("answers a repeated approval with the stored observation", async () => {
      const prepared = await setup();
      const callId = await propose(prepared, "ticket one");
      const approve = (idempotencyKey?: string) =>
        post(prepared, prepared.token, "/agent/approve", {
          callId,
          approved: true,
          idempotencyKey,
        });
      expect((await approve()).status).toBe(400);
      const first = await approve("k1");
      expect(first.step?.result?.result).toBe("ticket:ticket one");
      // The response was lost and the client sends the same request again.
      const second = await approve("k1");
      expect(second.status).toBe(200);
      expect(second.step).toEqual(first.step);
      // Another key must not run the same call a second time.
      expect((await approve("k2")).status).toBe(409);
    });

    it("refuses a used key for a different payload with 422", async () => {
      const prepared = await setup();
      const approve = async (prompt: string, idempotencyKey: string) =>
        post(prepared, prepared.token, "/agent/approve", {
          callId: await propose(prepared, prompt),
          approved: true,
          idempotencyKey,
        });
      expect((await approve("ticket one", "k1")).status).toBe(200);
      expect((await approve("ticket two", "k1")).status).toBe(422);
      const fresh = await approve("ticket two", "k2");
      expect(fresh.step?.result?.result).toBe("ticket:ticket two");
    });

    it("keeps approvals and tool results inside the tenant and the user", async () => {
      const prepared = await setup();
      const callId = await propose(prepared, "ticket one");
      const stranger = sessionFor(prepared, { tenantId: "team_other" });
      for (const approved of [true, false]) {
        const refused = await post(prepared, stranger, "/agent/approve", {
          callId,
          approved,
          idempotencyKey: "k1",
        });
        expect(refused.status).toBe(409);
      }
      // A turn of somebody else does not remove the pending call.
      await post(prepared, stranger, "/agent/turn", { prompt: "anything" });
      const colleague = sessionFor(prepared, { userId: "usr_bob" });
      const approval = await post(prepared, colleague, "/agent/approve", {
        callId,
        approved: true,
        idempotencyKey: "k1",
      });
      expect(approval.status).toBe(200);

      const contextOf = async (credential: string) => {
        const session = prepared.service.auth.verifySessionToken(
          credential,
          NOW,
        );
        if (!session) throw new Error("the fixture session is not valid");
        const { tenantId } = session;
        const input = { prompt: "x", tenantId, session };
        return (await prepared.service.chatContext(input)).context ?? "";
      };
      expect(await contextOf(prepared.token)).toContain("ticket:ticket one");
      expect(await contextOf(stranger)).toBe("");
      expect(await contextOf(colleague)).toBe("");
    });

    it("gives each of two turns at the same time its own session and steps", async () => {
      const prepared = await setup();
      const agent = prepared.service.state.agent as V2Module.LoreAgentRuntime;
      agent.registerTool({
        name: "who_am_i",
        description: "The user of the turn",
        parameters: { type: "object", properties: {} },
        requiresApproval: false,
        execute: (_args, session) => session.tenantId,
      });
      agent.plan = async (_prompt, { tenantId }, transcript = []) => {
        await new Promise((done) =>
          setTimeout(done, tenantId === TENANT ? 10 : 1),
        );
        return transcript.length
          ? { thought: "", answer: transcript[1]?.content ?? "" }
          : { thought: "", tool: "who_am_i", arguments: {} };
      };
      const stranger = sessionFor(prepared, { tenantId: "team_other" });
      const [mine, theirs] = await Promise.all(
        [prepared.token, stranger].map((credential) =>
          post(prepared, credential, "/agent/turn", { prompt: "who" }),
        ),
      );
      expect(mine?.steps).toMatchObject([{ result: { result: TENANT } }, {}]);
      expect(theirs?.steps).toMatchObject([
        { result: { result: "team_other" } },
        {},
      ]);
      expect(mine?.answer).toBe(`Observation 1 from who_am_i: "${TENANT}"`);
    });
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
    // The validation error went back to the model; no recording answers that request,
    // so the turn ends as an error instead of running the tool with bad arguments.
    const body = (await res.json()) as {
      status: string;
      steps: Array<{ result?: { isError?: boolean } }>;
    };
    expect(body.status).toBe("error");
    expect(body.steps[0]?.result?.isError).toBe(true);
  });

  it("keeps a key for one call, also when two calls look alike", async () => {
    const { app, service, token, session } = await prepare(v2 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const agent = v2.agentOf(service);
    const ticket = { title: "same", body: "same" };
    const first = agent.requestApproval("draft_ticket", ticket, session);
    const second = agent.requestApproval("draft_ticket", ticket, session);
    const approve = async (call: { id: string }) => {
      const res = await app.request("/agent/approve", {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify({
          callId: call.id,
          approved: true,
          idempotencyKey: "k",
        }),
      });
      return res.status;
    };
    expect(await approve(first)).toBe(200);
    // The stored result is the first call's. The second one is not told that it ran.
    expect(await approve(second)).toBe(422);
    expect(await approve(first)).toBe(200);
  });
});
