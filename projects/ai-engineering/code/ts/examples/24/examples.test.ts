import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { handle, handleLine } from "./kestrel_server.ts";
import { StdioClient } from "./stdio_client.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

for (const name of ["stdio_client", "http_auth"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/24/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/24/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

const meta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("a notification gets no reply and a bad line gets -32700", () => {
  expect(
    handle({
      jsonrpc: "2.0",
      method: "notifications/cancelled",
      params: { requestId: 1 },
    }),
  ).toBeNull();
  expect(handleLine("{not json")).toEqual({
    jsonrpc: "2.0",
    id: null,
    error: { code: -32700, message: "Parse error" },
  });
});

test("an unknown resource is -32602 with the uri, not an empty contents list", () => {
  const reply = handle({
    jsonrpc: "2.0",
    id: 1,
    method: "resources/read",
    params: { uri: "kestrel://nope", _meta: meta },
  });
  expect(reply?.error).toEqual({
    code: -32602,
    message: "Resource not found",
    data: { uri: "kestrel://nope" },
  });
});

test("an id must be a string or an integer", () => {
  const reply = handle({
    jsonrpc: "2.0",
    id: 1.5,
    method: "tools/list",
    params: { _meta: meta },
  });
  expect(reply?.id).toBeNull();
  expect(reply?.error).toMatchObject({ code: -32600 });
});

test("escalating twice pages the team once and says so", () => {
  const escalate = () => {
    const reply = handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "escalate_incident",
        arguments: {
          id: "KES-INCIDENT-004",
          reason: "customers cannot sign in",
        },
        _meta: meta,
      },
    });
    return JSON.stringify(reply?.result);
  };
  expect(escalate()).toContain("escalated; the owning team has been paged.");
  expect(escalate()).toContain(
    "already escalated; the owning team was not paged again.",
  );
});

test("a request to a server that died is refused, not left waiting", async () => {
  // Reads one line, then dies without an answer.
  const dies = 'process.stdin.once("data", () => process.exit(3))';
  const client = new StdioClient(process.execPath, ["-e", dies]);
  await expect(client.request("tools/list")).rejects.toThrow(
    "the server exited with code 3",
  );
  await expect(client.request("tools/list")).rejects.toThrow(
    "the server exited with code 3",
  );
  expect(await client.close()).toBe(3);
});
