import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { handle, handleLine } from "./kestrel_server.ts";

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
