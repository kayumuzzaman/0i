import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LoreMcpService } from "./lore_mcp.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 40 Example: Lore MCP & Ambient Services", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_mcp.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/40/lore_mcp.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/40/lore_mcp.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("enforces OAuth scope restrictions on JSON-RPC tools/call", () => {
    const service = new LoreMcpService();
    service.registerTool({
      name: "get_metrics",
      description: "Read metrics",
      requiredScope: "tools:read",
      execute: () => "p99=12ms",
    });

    const token = service.issueToken("client-1", ["tools:read"]);

    // Authorized call
    const res = service.handleJsonRpc(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "get_metrics" },
      },
      token,
    );
    expect(res.status).toBe(200);
    expect(
      (res.body?.result as { content: Array<{ text: string }> } | undefined)
        ?.content[0].text,
    ).toBe("p99=12ms");

    // Call without token
    const unauth = service.handleJsonRpc({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "get_metrics" },
    });
    expect(unauth.status).toBe(401);
  });

  it("answers a missing scope with HTTP 403 insufficient_scope", () => {
    const service = new LoreMcpService();
    let ran = false;
    service.registerTool({
      name: "cordon_node",
      description: "Cordon a node",
      requiredScope: "tools:admin",
      execute: () => {
        ran = true;
        return "cordoned";
      },
    });
    const res = service.handleJsonRpc(
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "cordon_node" },
      },
      service.issueToken("client-1", ["tools:read"]),
    );
    expect(res.status).toBe(403);
    expect(res.wwwAuthenticate).toBe(
      'Bearer error="insufficient_scope", scope="tools:admin"',
    );
    expect(res.body).toBeUndefined();
    expect(ran).toBe(false);
  });

  it("triggers ambient scheduled digests with status DRAFT_READY", () => {
    const service = new LoreMcpService();
    const digest = service.triggerAmbientDigest("infra", 15, "sched_key_1");
    expect(digest.status).toBe("DRAFT_READY");
    expect(digest.summary).toContain("Weekly Digest");
    expect(digest.summary).toContain("15 telemetry signals");
  });
});
