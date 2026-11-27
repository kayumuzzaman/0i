import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V4Module from "../../v4/index.ts";
import {
  authHeader,
  capabilities,
  prepare,
  response,
  TENANT,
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
    sandbox.close();
  });

  it("enforces a wall-clock deadline on a runaway process", async () => {
    const { service } = await prepare(v4 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const old = v4.sandboxOf(service) as V4Module.LoreSandboxExecutor;
    old.close();
    const sandbox = new v4.LoreSandboxExecutor({ timeoutMs: 200 });
    service.state.sandbox = sandbox;
    const result = await sandbox.execute({
      argv: ["node", "-e", "while (true) {}"],
    });
    expect(result.exitCode).toBe(v4.TIMEOUT_EXIT_CODE);
    expect(result.executionTimeMs).toBeLessThan(5_000);
    sandbox.close();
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
      sandbox.close();
    },
  );

  it("uses recorded media fixtures instead of canned transcriptions", async () => {
    const audio = Buffer.from("pcm-bytes").toString("base64");
    const transcriptionRequest = {
      purpose: "transcription",
      model: "recorded-stt",
      tenantId: "media",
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
});
