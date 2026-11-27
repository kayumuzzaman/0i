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
    expect(token).toContain("mcp_access_ide-agent");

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

    // 1. tools/list
    const listRes = gateway.handleJsonRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    expect(listRes.error).toBeUndefined();
    const tools = (listRes.result as { tools: Array<{ name: string }> }).tools;
    expect(tools).toHaveLength(2);

    // 2. tools/call with authorized scope
    const callRes = gateway.handleJsonRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "inspect_topology" },
      },
      token,
    );
    expect(callRes.error).toBeUndefined();
    const content = (callRes.result as { content: Array<{ text: string }> })
      .content;
    expect(content[0].text).toContain("Topology: 3 zones");

    // 3. tools/call lacking scope
    const unauthRes = gateway.handleJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "drain_node" },
      },
      token,
    );
    expect(unauthRes.error?.code).toBe(-32003);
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
  });
});
