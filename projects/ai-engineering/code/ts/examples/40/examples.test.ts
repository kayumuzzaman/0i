import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DigestStore, handle, TokenStore, VERSION } from "./lore_mcp.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

const meta = {
  "io.modelcontextprotocol/protocolVersion": VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

describe("Chapter 40 example: the MCP endpoint's checks and the digest", () => {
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

  it("stores only token hashes and refuses expired tokens", () => {
    const store = new TokenStore();
    const token = store.issue({
      client: "c",
      tenantId: "t",
      scopes: [],
      expiresAt: 10,
    });
    expect(store.byHash.has(token)).toBe(false);
    expect(store.verify(token, 9)?.client).toBe("c");
    expect(store.verify(token, 10)).toBeNull();
  });

  it("checks the mirrored headers before it runs a tool", () => {
    const store = new TokenStore();
    const token = store.issue({
      client: "c",
      tenantId: "t",
      scopes: ["tools:read"],
      expiresAt: 10,
    });
    let runs = 0;
    const tools = { a: { scope: "tools:read", run: () => ++runs } };
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "a", arguments: {}, _meta: meta },
    };
    const headers = {
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": "tools/call",
      "Mcp-Name": "b",
    };
    expect(handle({ headers, body }, store, tools, 0).status).toBe(400);
    expect(runs).toBe(0);
    const good = { ...headers, "Mcp-Name": "a" };
    expect(handle({ headers: good, body }, store, tools, 0).status).toBe(200);
    expect(runs).toBe(1);
  });

  it("returns a stored digest for the same tenant, groups and key", () => {
    const digests = new DigestStore();
    const events = [{ source: "s", summary: "x" }];
    digests.run("t", ["b", "a"], "k", events);
    expect(digests.run("t", ["a", "b"], "k", events).replay).toBe(true);
    expect(digests.run("u", ["a", "b"], "k", events).replay).toBe(false);
    expect(digests.calls).toBe(2);
  });
});
