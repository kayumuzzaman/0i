import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/mcp_ambient_gateway.ts";

const labMod = await load<typeof LabModule>("mcp_ambient_gateway");

describe("Lab 40: MCP Server with OAuth & Ambient Digest Gateway", () => {
  it("Checkpoint 1: registers clients, issues scoped OAuth tokens, and validates expiration", () => {
    const gateway = new labMod.McpAmbientGateway();
    gateway.registerClient("ide-agent", "secret-agent-key", [
      "tools:read",
      "tools:execute",
    ]);

    const now = 200000;
    const token = gateway.issueToken(
      "ide-agent",
      "secret-agent-key",
      "tools:read",
      3600,
      now,
    );
    // The token works until it expires.
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    expect(gateway.handleJsonRpc(list, token, now + 3599).status).toBe(200);
    const expired = gateway.handleJsonRpc(list, token, now + 3600);
    expect(expired.status).toBe(401);
    expect(expired.wwwAuthenticate).toMatch(/^Bearer /);

    // Random, so a second token of the same second differs; only a hash is kept.
    const second = gateway.issueToken(
      "ide-agent",
      "secret-agent-key",
      "tools:read",
      3600,
      now,
    );
    expect(second).not.toBe(token);
    // 32 bytes are 43 characters of base64url.
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(inspect(gateway, { depth: 10 })).not.toContain(token);

    // Invalid secret throws
    expect(() => {
      gateway.issueToken("ide-agent", "wrong-secret", "tools:read", 3600, now);
    }).toThrow(/Invalid credentials/);

    // Unallowed scope throws
    expect(() => {
      gateway.issueToken(
        "ide-agent",
        "secret-agent-key",
        "admin:all",
        3600,
        now,
      );
    }).toThrow(/Unauthorized scope/);
  });

  it("Checkpoint 2: dispatches JSON-RPC tools/list and tools/call with scope enforcement", () => {
    const gateway = new labMod.McpAmbientGateway();
    gateway.registerClient("client-dev", "sec-123", ["tools:read"]);
    const token = gateway.issueToken("client-dev", "sec-123", "tools:read");

    gateway.registerTool({
      name: "inspect_topology",
      description: "Inspect cluster network topology",
      inputSchema: { type: "object" },
      requiredScope: "tools:read",
      handler: () => "Topology: 3 zones, 12 nodes active.",
    });

    gateway.registerTool({
      name: "drain_node",
      description: "Drain Kubernetes node",
      inputSchema: { type: "object" },
      requiredScope: "tools:admin",
      handler: () => "Node drained.",
    });

    gateway.registerTool({
      name: "read_metrics",
      description: "Read cluster metrics",
      inputSchema: { type: "object" },
      requiredScope: "tools:read",
      handler: () => {
        throw new Error("metrics store offline");
      },
    });
    const send = (
      method: string,
      params?: Record<string, unknown>,
      bearer: string | undefined = token,
      jsonrpc = "2.0",
    ) => gateway.handleJsonRpc({ jsonrpc, id: 7, method, params }, bearer);

    // 1. tools/list
    const listed = send("tools/list");
    expect(listed.status).toBe(200);
    const list = listed.body?.result as {
      resultType: string;
      tools: Array<{ name: string; inputSchema: unknown }>;
      ttlMs: number;
      cacheScope: string;
    };
    expect(list.resultType).toBe("complete");
    expect(list.tools).toHaveLength(3);
    expect(list.tools[0]?.inputSchema).toEqual({ type: "object" });
    expect(list.ttlMs).toBeGreaterThanOrEqual(0);
    expect(["public", "private"]).toContain(list.cacheScope);

    // 2. tools/call with authorized scope
    const called = send("tools/call", { name: "inspect_topology" });
    expect(called.status).toBe(200);
    expect(called.body?.error).toBeUndefined();
    const result = called.body?.result as { content: Array<{ text: string }> };
    expect(result.content[0]?.text).toContain("Topology: 3 zones");

    // 3. tools/call lacking scope: HTTP 403 with a challenge
    const denied = send("tools/call", { name: "drain_node" });
    expect(denied.status).toBe(403);
    expect(denied.wwwAuthenticate).toContain('error="insufficient_scope"');
    expect(denied.wwwAuthenticate).toContain('scope="tools:admin"');

    // 4. no token, or one that was never issued: HTTP 401 with a challenge
    const anonymous = gateway.handleJsonRpc({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/list",
    });
    expect(anonymous.status).toBe(401);
    expect(anonymous.wwwAuthenticate).toMatch(/^Bearer /);
    expect(send("tools/list", {}, "mcp_access_guess").status).toBe(401);

    // 5. protocol errors
    const unknownTool = send("tools/call", { name: "nope" });
    expect(unknownTool.status).toBe(200);
    expect(unknownTool.body?.error?.code).toBe(-32602);
    const unknownMethod = send("tools/delete");
    expect(unknownMethod.status).toBe(404);
    expect(unknownMethod.body?.error?.code).toBe(-32601);
    const malformed = send("tools/list", {}, token, "1.0");
    expect(malformed.status).toBe(400);
    expect(malformed.body?.error?.code).toBe(-32600);

    // 6. a tool that throws: a result with isError
    const failed = send("tools/call", { name: "read_metrics" });
    expect(failed.status).toBe(200);
    expect(failed.body?.error).toBeUndefined();
    const failure = failed.body?.result as {
      isError: boolean;
      content: Array<{ text: string }>;
    };
    expect(failure.isError).toBe(true);
    expect(failure.content[0]?.text).toContain("metrics store offline");
  });

  it("Checkpoint 3: transcribes audio payloads and aggregates ambient digests idempotently", () => {
    const gateway = new labMod.McpAmbientGateway();

    // Voice transcription
    const fakeAudio = Buffer.from("audio-pcm-data").toString("base64");
    const voice = gateway.transcribeVoiceAudio(fakeAudio);
    expect(voice.text).toContain("auth-service P99 latency degraded");
    expect(voice.confidence).toBeGreaterThan(0.9);

    // Ambient digest
    const events: LabModule.AmbientIncidentEvent[] = [
      {
        source: "datadog",
        severity: "HIGH",
        message: "Error spike in payment-gateway",
      },
      {
        source: "slack",
        severity: "LOW",
        message: "Oncall rotation scheduled",
      },
    ];

    const digest1 = gateway.generateAmbientDigest(
      "team-payment",
      events,
      "key-sched-44",
    );
    expect(digest1.isCached).toBe(false);
    expect(digest1.summary).toContain("2 events processed, 1 critical");

    // Idempotent retry returns cached digest
    const digest2 = gateway.generateAmbientDigest(
      "team-payment",
      events,
      "key-sched-44",
    );
    expect(digest2.isCached).toBe(true);
    expect(digest2.digestId).toBe(digest1.digestId);

    // The key names the job and the hour, so another team may send the same one.
    const other = gateway.generateAmbientDigest(
      "team-search",
      [],
      "key-sched-44",
    );
    expect(other.isCached).toBe(false);
    expect(other.summary).toContain("Team team-search");
    expect(other.digestId).not.toBe(digest1.digestId);
  });
});
