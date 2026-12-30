/**
 * Chapter 24: an MCP client that starts kestrel_server.ts as a child process
 * and talks to it over stdio, revision 2026-07-28.
 *
 *   node examples/24/stdio_client.ts
 *
 * Everything below is a real process and real pipes; nothing is simulated.
 * The Python track's stdio_client.py starts kestrel_server.py the same way.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

type Json = Record<string, any>;

// #region client
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": {
    name: "kestrel-agent",
    version: "1.0.0",
  },
  "io.modelcontextprotocol/clientCapabilities": {},
};

export class StdioClient {
  private nextId = 1;
  private waiting = new Map<
    number,
    { resolve: (reply: Json) => void; reject: (error: Error) => void }
  >();
  private child;
  private died?: Error;
  private closed: Promise<number | null>;
  readonly log: string[] = [];

  constructor(command: string, args: string[]) {
    this.child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    // One JSON-RPC message per line; match each reply to its request by id.
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      const reply = JSON.parse(line) as Json;
      this.waiting.get(reply.id)?.resolve(reply);
      this.waiting.delete(reply.id);
    });
    // stderr is the server's log, not an error channel: keep it, show it later.
    createInterface({ input: this.child.stderr }).on("line", (line) =>
      this.log.push(line),
    );
    // A server that died answers nobody, so refuse every request that still waits.
    const fail = (error: Error) => {
      this.died = error;
      for (const { reject } of this.waiting.values()) reject(error);
      this.waiting.clear();
    };
    this.child.on("error", fail); // the command did not start
    this.child.stdin.on("error", () => {}); // "close" tells us why the pipe broke
    this.closed = new Promise((resolve) => {
      // "close" comes after the server's pipes drain.
      this.child.on("close", (code) => {
        fail(new Error(`the server exited with code ${code}`));
        resolve(code);
      });
    });
  }

  sendRaw(line: string, id: number): Promise<Json> {
    return new Promise((resolve, reject) => {
      if (this.died) return reject(this.died);
      this.waiting.set(id, { resolve, reject });
      this.child.stdin.write(`${line}\n`);
    });
  }

  request(method: string, params: Json = {}, meta: Json = META): Promise<Json> {
    const id = this.nextId++;
    const message = {
      jsonrpc: "2.0",
      id,
      method,
      params: { ...params, _meta: meta },
    };
    return this.sendRaw(JSON.stringify(message), id);
  }

  /** Shutdown as the stdio transport describes it: close stdin, wait for exit. */
  close(): Promise<number | null> {
    this.child.stdin.end();
    return this.closed;
  }
}
// #endregion client

function show(label: string, value: unknown): void {
  console.log(`${label} ${JSON.stringify(value)}`);
}

// #region session
async function main(): Promise<void> {
  const server = fileURLToPath(new URL("./kestrel_server.ts", import.meta.url));
  const client = new StdioClient(process.execPath, [server]);

  console.log("== 1. server/discover (optional, but a cheap first probe)");
  const discover = (await client.request("server/discover")).result;
  show("versions:", discover.supportedVersions);
  show("capabilities:", discover.capabilities);
  show("serverInfo:", discover._meta["io.modelcontextprotocol/serverInfo"]);

  console.log("\n== 2. tools/list");
  const tools = (await client.request("tools/list")).result;
  for (const tool of tools.tools) {
    console.log(
      `${tool.name}: readOnly=${tool.annotations.readOnlyHint} required=${JSON.stringify(tool.inputSchema.required ?? [])}`,
    );
  }
  show("cache:", { ttlMs: tools.ttlMs, cacheScope: tools.cacheScope });

  console.log("\n== 3. tools/call get_incident");
  const got = (
    await client.request("tools/call", {
      name: "get_incident",
      arguments: { id: "KES-INCIDENT-004" },
    })
  ).result;
  show("isError:", got.isError);
  show("structuredContent:", got.structuredContent);

  console.log("\n== 4. tools/call with a wrong id: a tool execution error");
  const bad = (
    await client.request("tools/call", {
      name: "get_incident",
      arguments: { id: "KES-INCIDENT-999" },
    })
  ).result;
  show("isError:", bad.isError);
  console.log(`text: ${bad.content[0].text}`);

  console.log("\n== 5. resources and prompts");
  const read = (
    await client.request("resources/read", {
      uri: "kestrel://incidents/KES-INCIDENT-001",
    })
  ).result;
  show("resources/read:", {
    mimeType: read.contents[0].mimeType,
    cacheScope: read.cacheScope,
  });
  const prompt = (
    await client.request("prompts/get", {
      name: "handoff_note",
      arguments: { incident_id: "KES-INCIDENT-008" },
    })
  ).result;
  console.log(
    `prompts/get: ${prompt.messages[0].role}: ${prompt.messages[0].content.text.slice(0, 72)}...`,
  );

  console.log("\n== 6. protocol errors");
  const unknownTool = await client.request("tools/call", {
    name: "drop_tables",
    arguments: {},
  });
  show("unknown tool:", unknownTool.error);
  const oldVersion = await client.request(
    "tools/list",
    {},
    { ...META, "io.modelcontextprotocol/protocolVersion": "2025-11-25" },
  );
  show("old version:", oldVersion.error);
  const handshake = await client.request("initialize", {
    protocolVersion: "2025-11-25",
  });
  show("initialize:", handshake.error);
  const noMeta = await client.sendRaw(
    '{"jsonrpc":"2.0","id":99,"method":"tools/list"}',
    99,
  );
  show("no _meta:", noMeta.error);

  console.log("\n== 7. shutdown: close stdin, wait for the process");
  console.log(`exit code: ${await client.close()}`);
  show("server stderr:", client.log);
}
// #endregion session

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
