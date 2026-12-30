import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ServerModule from "../solution/server.ts";

const mod = await load<typeof ServerModule>("server");

describe("Lab 24: MCP 2026-07-28 server and client", () => {
  it("Checkpoint 1: discovers the server and lists tools without initialize", async () => {
    const server = new mod.KestrelMcpServer();
    const client = new mod.KestrelMcpClient(server);

    const discovery = await client.sendRequest("server/discover");
    expect(discovery.result).toBeDefined();
    const info = discovery.result as {
      resultType: string;
      supportedVersions: string[];
      _meta: Record<string, { name: string }>;
    };
    expect(info.resultType).toBe("complete");
    expect(info.supportedVersions).toEqual(["2026-07-28"]);
    expect(info._meta["io.modelcontextprotocol/serverInfo"].name).toBe(
      "kestrel-mcp-server",
    );

    const list = await client.sendRequest("tools/list");
    for (const cacheable of [discovery.result, list.result]) {
      const hints = cacheable as { ttlMs: number; cacheScope: string };
      expect(hints.ttlMs).toBeGreaterThanOrEqual(0);
      expect(["public", "private"]).toContain(hints.cacheScope);
    }
    const tools = (list.result as { tools: { name: string }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "kestrel_get_incident",
      "kestrel_escalate_incident",
    ]);
  });

  it("Checkpoint 2: invokes tools via tools/call and parses results", async () => {
    const server = new mod.KestrelMcpServer();
    const client = new mod.KestrelMcpClient(server);

    const getRes = await client.sendRequest("tools/call", {
      name: "kestrel_get_incident",
      arguments: { incident_id: "INC-551" },
    });
    expect(getRes.result).toBeDefined();
    const content = getRes.result as {
      resultType: string;
      isError: boolean;
      content: { text: string }[];
    };
    expect(content.resultType).toBe("complete");
    expect(content.isError).toBe(false);
    const data = JSON.parse(content.content[0]?.text ?? "{}");
    expect(data.id).toBe("INC-551");
    expect(data.severity).toBe("P2");

    const escRes = await client.sendRequest("tools/call", {
      name: "kestrel_escalate_incident",
      arguments: { incident_id: "INC-551", reason: "Customer portal down" },
    });
    const escData = JSON.parse(
      (escRes.result as { content: { text: string }[] }).content[0]?.text ??
        "{}",
    );
    expect(escData.severity).toBe("P1");
    expect(escData.oncallNotified).toBe(true);
  });

  it("Checkpoint 3: uses the right codes for unknown tools and methods", async () => {
    const server = new mod.KestrelMcpServer();
    const client = new mod.KestrelMcpClient(server);

    const errRes = await client.sendRequest("tools/call", {
      name: "non_existent_tool",
      arguments: {},
    });
    expect(errRes.error?.code).toBe(-32602);
    expect(errRes.error?.message).toContain("Unknown tool");

    const methodRes = await client.sendRequest("no/such/method");
    expect(methodRes.error?.code).toBe(-32601);
  });

  it("Checkpoint 4: rejects unsupported versions, missing _meta, and bad arguments", async () => {
    const server = new mod.KestrelMcpServer();
    const client = new mod.KestrelMcpClient(server);
    const oldClient = new mod.KestrelMcpClient(server, "1900-01-01");

    const versionRes = await oldClient.sendRequest("tools/list");
    const versionError: { code?: number; data?: unknown } =
      versionRes.error ?? {};
    expect(versionError.code).toBe(-32022);
    expect((versionError.data as { supported: string[] }).supported).toEqual([
      "2026-07-28",
    ]);

    const noMeta = server.handleRequest({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/list",
    });
    expect(noMeta.error?.code).toBe(-32602);

    // An argument that the tool's schema requires is missing or empty.
    for (const [name, args] of [
      ["kestrel_get_incident", {}],
      ["kestrel_get_incident", { incident_id: "" }],
      ["kestrel_escalate_incident", { incident_id: "INC-551" }],
      ["kestrel_escalate_incident", { incident_id: "INC-551", reason: "" }],
    ] as const) {
      const execError = await client.sendRequest("tools/call", {
        name,
        arguments: args,
      });
      expect((execError.result as { isError: boolean }).isError).toBe(true);
    }
  });
});
