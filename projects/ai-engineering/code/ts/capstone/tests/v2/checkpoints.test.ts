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
      const plan = { tool: "who_am_i", arguments: {}, thought: "" };
      agent.plan = async (_prompt, { tenantId }) => {
        await new Promise((done) =>
          setTimeout(done, tenantId === TENANT ? 10 : 1),
        );
        return plan;
      };
      const stranger = sessionFor(prepared, { tenantId: "team_other" });
      const [mine, theirs] = await Promise.all(
        [prepared.token, stranger].map((credential) =>
          post(prepared, credential, "/agent/turn", { prompt: "who" }),
        ),
      );
      expect(mine?.steps).toMatchObject([{ result: { result: TENANT } }]);
      expect(theirs?.steps).toMatchObject([
        { result: { result: "team_other" } },
      ]);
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
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("error");
  });
});
