import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V4Module from "../../v4/index.ts";
import {
  authHeader,
  capabilities,
  prepare,
  response,
  sessionFor,
  TENANT,
  USER,
} from "../_harness.ts";

const v4 = await load<typeof V4Module>("index");

describe("Capstone v4 = v3 + real sandbox and recorded ambient seams", () => {
  it("keeps every earlier capability", async () => {
    const { app } = await prepare(v4 as never, { prompt: "x", tokens: ["y"] });
    expect(await capabilities(app)).toEqual(
      expect.arrayContaining([
        "auth.scoped-sessions",
        "agent.approval",
        "mcp.scoped-oauth",
        "sandbox.process-boundary",
        "ambient.idempotent-digest",
      ]),
    );
  });

  it("runs an allowlisted process and refuses a non-allowlisted one", async () => {
    const { service } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const sandbox = v4.sandboxOf(service) as V4Module.LoreSandboxExecutor;
    const ok = await sandbox.execute({ argv: ["echo", "hello-sandbox"] });
    expect(ok.success).toBe(true);
    expect(ok.stdout.trim()).toBe("hello-sandbox");
    // Seatbelt is macOS-only; elsewhere the sandbox is process-only (Chapter 22).
    expect(ok.enforcement).toBe(
      process.platform === "darwin" ? "seatbelt" : "process-only",
    );

    const denied = await sandbox.execute({
      argv: ["sh", "-c", "echo should-not-run"],
    });
    expect(denied.success).toBe(false);
    expect(denied.exitCode).toBe(v4.DENIED_EXIT_CODE);
    expect(denied.stdout).toBe("");
  });

  it("reports the enforcement level to the caller and only to that user's events", async () => {
    const prepared = await prepare(v4 as never, { prompt: "x", tokens: ["y"] });
    const { app, token } = prepared;
    const run = await app.request("/sandbox/run", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ argv: ["true"] }),
    });
    expect(await run.json()).toMatchObject({
      success: true,
      enforcement: process.platform === "darwin" ? "seatbelt" : "process-only",
    });
    const events = async (credential: string) => {
      const res = await app.request("/events", {
        headers: authHeader(credential),
      });
      const body = (await res.json()) as { events: Array<{ event: string }> };
      return body.events.map((e) => e.event);
    };
    expect(await events(token)).toEqual(["sandbox"]);
    const other = sessionFor(prepared, { tenantId: "team_other" });
    expect(await events(other)).toEqual([]);
  });

  it("starts each run in an empty directory that is gone afterwards", async () => {
    const prepared = await prepare(v4 as never, { prompt: "x", tokens: ["y"] });
    const run = async (credential: string, code: string) => {
      const res = await prepared.app.request("/sandbox/run", {
        method: "POST",
        headers: {
          ...authHeader(credential),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ argv: ["node", "-e", code] }),
      });
      const body = (await res.json()) as { success: boolean; stdout: string };
      expect(body).toMatchObject({ success: true });
      return body.stdout.trim();
    };

    const workdir = await run(
      prepared.token,
      "fs.writeFileSync('notes.txt', 'team_sre only'); console.log(process.cwd())",
    );
    expect(existsSync(workdir)).toBe(false);
    // Nobody finds the file: not another tenant, and not the next run of the same user.
    const listing = "console.log(JSON.stringify(fs.readdirSync('.')))";
    const other = sessionFor(prepared, { tenantId: "team_other" });
    expect(await run(other, listing)).toBe("[]");
    expect(await run(prepared.token, listing)).toBe("[]");
  });

  it("enforces a wall-clock deadline on a runaway process", async () => {
    const { service } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const sandbox = new v4.LoreSandboxExecutor({ timeoutMs: 200 });
    service.state.sandbox = sandbox;
    const result = await sandbox.execute({
      argv: ["node", "-e", "while (true) {}"],
    });
    expect(result.exitCode).toBe(v4.TIMEOUT_EXIT_CODE);
    expect(result.executionTimeMs).toBeLessThan(5_000);
  });

  it.skipIf(process.platform !== "darwin")(
    "blocks writes outside the working directory and network egress",
    async () => {
      const { service } = await prepare(v4 as never, {
        prompt: "x",
        tokens: ["y"],
      });
      const sandbox = v4.sandboxOf(service) as V4Module.LoreSandboxExecutor;
      const target = `/tmp/lore-sandbox-escape-${process.pid}`;
      const write = await sandbox.execute({
        argv: ["node", "-e", `require('fs').writeFileSync('${target}','x')`],
      });
      expect(write.success).toBe(false);
      expect(existsSync(target)).toBe(false);
      const egress = await sandbox.execute({
        argv: ["node", "-e", "require('https').get('https://example.com')"],
      });
      expect(egress.exitCode).not.toBe(0);
    },
  );

  it("uses recorded media fixtures instead of canned transcriptions", async () => {
    const audio = Buffer.from("pcm-bytes").toString("base64");
    const transcriptionRequest = {
      purpose: "transcription",
      model: "recorded-stt",
      tenantId: TENANT,
      messages: [
        {
          role: "user" as const,
          content: `en:${Buffer.from(audio, "base64").length}`,
        },
      ],
    };
    const { app, token } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: transcriptionRequest,
          response: response(["Incident report from the recorded fixture"], {
            model: "recorded-stt",
            metadata: { confidence: 0.93 },
          }),
        },
      ],
    });
    const res = await app.request("/media/transcribe", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ audioBase64: audio }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      text: string;
      confidence: number;
      durationSeconds: number;
    };
    expect(body.text).toBe("Incident report from the recorded fixture");
    expect(body.confidence).toBe(0.93);
    expect(body.durationSeconds).toBeGreaterThan(0);
  });

  it("answers 502 when the provider of a media call or a digest fails", async () => {
    // No recording for either request: the provider throws.
    const { app, token } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { ...authHeader(token), "X-Idempotency-Key": "run-1" },
        body: JSON.stringify(body),
      });
    const audioBase64 = Buffer.from("not recorded").toString("base64");
    for (const res of [
      await post("/media/transcribe", { audioBase64 }),
      await post("/ambient/digest", { events: [] }),
    ]) {
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({
        error: "upstream provider unavailable",
      });
    }
  });

  it("filters ambient events before they reach a recording and is idempotent", async () => {
    const events = [
      { source: "pager", summary: "latency spike", timestamp: 1 },
      {
        source: "mail",
        summary: "SECRET root note",
        timestamp: 2,
        requiredGroup: "incidents",
      },
    ];
    const digestRequest = {
      purpose: "ambient-digest",
      model: "recorded-summariser",
      tenantId: TENANT,
      messages: [{ role: "user" as const, content: "[pager] latency spike" }],
    };
    const { app, token } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: digestRequest,
          response: response(["Weekly digest: latency spike"], {
            model: "recorded-summariser",
          }),
        },
      ],
    });
    const post = () =>
      app.request("/ambient/digest", {
        method: "POST",
        headers: {
          ...authHeader(token),
          "Content-Type": "application/json",
          "X-Idempotency-Key": "week-1",
        },
        body: JSON.stringify({ events }),
      });
    const first = (await (await post()).json()) as {
      digestId: string;
      summary: string;
      sourcesCount: number;
    };
    const second = (await (await post()).json()) as { digestId: string };
    expect(first.sourcesCount).toBe(1);
    expect(first.summary).toBe("Weekly digest: latency spike");
    expect(second.digestId).toBe(first.digestId);
  });

  it("keeps a digest inside its tenant and its access groups", async () => {
    const digestRequest = (tenantId: string, content: string) => ({
      purpose: "ambient-digest",
      model: "recorded-summariser",
      tenantId,
      messages: [{ role: "user" as const, content }],
    });
    const restricted = "[mail] SECRET of team_sre";
    const prepared = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
      extra: [
        {
          request: digestRequest(TENANT, restricted),
          response: response(["secret digest"]),
        },
        {
          request: digestRequest(TENANT, ""),
          response: response(["nothing to report"]),
        },
        {
          request: digestRequest("team_other", "[pager] our own event"),
          response: response(["other digest"]),
        },
      ],
    });
    // The key names the job and the hour, so it is the same for everybody.
    const post = async (
      user: Parameters<typeof sessionFor>[1],
      event: Record<string, unknown>,
    ) => {
      const res = await prepared.app.request("/ambient/digest", {
        method: "POST",
        headers: {
          ...authHeader(sessionFor(prepared, user)),
          "Content-Type": "application/json",
          "X-Idempotency-Key": "weekly-digest:2026-12-21T08:00Z",
        },
        body: JSON.stringify({ events: [{ timestamp: 1, ...event }] }),
      });
      return (await res.json()) as { digestId: string; summary: string };
    };
    const secret = {
      source: "mail",
      summary: "SECRET of team_sre",
      requiredGroup: "incidents",
    };
    const member = { userId: USER, accessGroups: ["incidents", "sre"] };
    const first = await post(member, secret);
    expect(first.summary).toBe("secret digest");
    // The order of the groups does not matter for a retry.
    const retry = { userId: USER, accessGroups: ["sre", "incidents"] };
    expect(await post(retry, secret)).toEqual(first);

    const colleague = { userId: "usr_bob", accessGroups: ["sre"] };
    const outside = await post(colleague, secret);
    expect(outside.summary).toBe("nothing to report");
    expect(outside.digestId).not.toBe(first.digestId);

    const stranger = { ...member, tenantId: "team_other" };
    const event = { source: "pager", summary: "our own event" };
    expect((await post(stranger, event)).summary).toBe("other digest");
  });
});
