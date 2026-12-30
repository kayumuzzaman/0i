/**
 * Chapter 37: a resumable agent stream with an approval gate, over real SSE.
 *
 *   node examples/37/stream_server.ts
 *
 * The server and the client run in one process on 127.0.0.1 and a free port;
 * the HTTP and the Server-Sent Events are real. The agent's turn is scripted
 * (a refund that needs a person's approval), so the run is the same every
 * time; the parts use the AI SDK UI message stream's shapes, and each event
 * also carries an SSE id so that a dropped client can resume with
 * Last-Event-ID.
 */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

type Part = Record<string, unknown> & { type: string };

// #region server
interface Turn {
  events: Part[]; // the buffer: event n has SSE id n + 1
  listeners: Set<ServerResponse>;
  waiting: string | null; // approvalId the turn is paused on
  done: boolean;
}
const turns = new Map<string, Turn>();

function push(turn: Turn, part: Part): void {
  turn.events.push(part);
  const frame = `id: ${turn.events.length}\ndata: ${JSON.stringify(part)}\n\n`;
  for (const res of turn.listeners) res.write(frame);
  if (part.type === "finish") {
    turn.done = true;
    for (const res of turn.listeners) res.end("data: [DONE]\n\n");
    turn.listeners.clear();
  }
}

/** The scripted agent: read the invoice, then stop and ask before refunding. */
function startTurn(id: string): void {
  const turn: Turn = {
    events: [],
    listeners: new Set(),
    waiting: null,
    done: false,
  };
  turns.set(id, turn);
  push(turn, { type: "start", messageId: `msg_${id}` });
  push(turn, { type: "text-start", id: "t1" });
  for (const word of ["I'll ", "check ", "the ", "invoice ", "first."])
    push(turn, { type: "text-delta", id: "t1", delta: word });
  push(turn, {
    type: "tool-input-available",
    toolCallId: "call_1",
    toolName: "lookup_invoice",
    input: { invoice: "KS-2026-0412" },
  });
  push(turn, {
    type: "tool-output-available",
    toolCallId: "call_1",
    output: { total: "1,284.48", status: "paid" },
  });
  push(turn, {
    type: "tool-input-available",
    toolCallId: "call_2",
    toolName: "issue_refund",
    input: { invoice: "KS-2026-0412", amount: "1,284.48" },
  });
  push(turn, {
    type: "tool-approval-request",
    toolCallId: "call_2",
    approvalId: "appr_1",
    reason: "Refunds move money",
  });
  turn.waiting = "appr_1"; // nothing more happens until a person answers
}

function resume(turn: Turn, approved: boolean, note: string): void {
  turn.waiting = null;
  push(turn, {
    type: "tool-approval-response",
    approvalId: "appr_1",
    approved,
    reason: note,
  });
  if (approved) {
    push(turn, {
      type: "tool-output-available",
      toolCallId: "call_2",
      output: { refund: "rf_77", amount: "1,284.48" },
    });
    for (const word of [" Refund ", "rf_77 ", "is ", "issued."])
      push(turn, { type: "text-delta", id: "t1", delta: word });
  } else {
    push(turn, {
      type: "text-delta",
      id: "t1",
      delta: " I have not issued the refund.",
    });
  }
  push(turn, { type: "text-end", id: "t1" });
  push(turn, { type: "finish", finishReason: "stop" });
}

/** The last event the client saw. A value that is not an id of this turn means: from the start. */
export function resumeAfter(
  header: string | string[] | undefined,
  newest: number,
): number {
  const seen = /^[0-9]{1,9}$/.test(String(header)) ? Number(header) : 0;
  return seen <= newest ? seen : 0;
}

function handler(req: IncomingMessage, res: ServerResponse): void {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const stream = /^\/turns\/([\w-]+)\/events$/.exec(url.pathname);
    const approve = /^\/turns\/([\w-]+)\/approvals\/([\w-]+)$/.exec(
      url.pathname,
    );
    if (req.method === "POST" && url.pathname === "/turns") {
      const id = `turn_${turns.size + 1}`;
      startTurn(id);
      res
        .writeHead(202, { "content-type": "application/json" })
        .end(JSON.stringify({ turnId: id }));
    } else if (req.method === "GET" && stream && turns.has(stream[1])) {
      const turn = turns.get(stream[1])!;
      const after = resumeAfter(
        req.headers["last-event-id"],
        turn.events.length,
      );
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        "x-accel-buffering": "no", // ask proxies not to buffer the stream
        "x-vercel-ai-ui-message-stream": "v1",
      });
      res.write(": resumed\n\n"); // a comment line: clients ignore it, proxies see traffic
      for (const [i, part] of turn.events.slice(after).entries()) {
        res.write(`id: ${after + i + 1}\ndata: ${JSON.stringify(part)}\n\n`);
      }
      if (turn.done) res.end("data: [DONE]\n\n");
      else {
        turn.listeners.add(res);
        res.on("close", () => turn.listeners.delete(res));
      }
    } else if (
      req.method === "POST" &&
      approve &&
      turns.get(approve[1])?.waiting === approve[2]
    ) {
      const { approved, note } = JSON.parse(body) as {
        approved: boolean;
        note: string;
      };
      res.writeHead(204).end();
      resume(turns.get(approve[1])!, approved, note);
    } else {
      res
        .writeHead(404, { "content-type": "application/json" })
        .end('{"error":"not_found"}');
    }
  });
}
// #endregion server

// #region client
/** Read an SSE stream; call onEvent for each event; stop early if it returns false. */
async function readStream(
  url: string,
  lastId: number,
  onEvent: (id: number, data: string) => boolean,
) {
  const res = await fetch(url, {
    headers: lastId ? { "last-event-id": String(lastId) } : {},
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let id = lastId;
  let data: string[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return id;
    buffer += decoder.decode(value, { stream: true });
    for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (line.startsWith(":")) continue; // comment
      if (line.startsWith("id: ")) id = Number(line.slice(4));
      else if (line.startsWith("data: ")) data.push(line.slice(6));
      else if (line === "" && data.length) {
        const keepGoing = onEvent(id, data.join("\n"));
        data = [];
        if (!keepGoing) {
          await reader.cancel(); // the "network" drops here
          return id;
        }
      }
    }
  }
}
// #endregion client

// #region session
function describe(part: Part): string {
  if (part.type === "text-delta")
    return `text-delta ${JSON.stringify(part.delta)}`;
  if (part.type === "tool-approval-response")
    return `${part.type} ${part.approvalId} approved=${part.approved}`;
  if (part.type.startsWith("tool-"))
    return `${part.type} ${part.toolName ?? part.toolCallId}${part.approvalId ? ` ${part.approvalId}` : ""}`;
  return part.type;
}

async function main(): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const { turnId } = (await (
    await fetch(`${base}/turns`, {
      method: "POST",
      body: '{"prompt":"Refund KS-2026-0412"}',
    })
  ).json()) as { turnId: string };
  const eventsUrl = `${base}/turns/${turnId}/events`;
  const seen = new Map<number, Part>();
  const take = (id: number, data: string) => {
    if (data === "[DONE]") return false;
    if (seen.has(id)) return true; // a replayed event we already have
    seen.set(id, JSON.parse(data) as Part);
    console.log(`  id ${String(id).padStart(2)} ${describe(seen.get(id)!)}`);
    return true;
  };

  console.log("== 1. connect, read five events, then lose the connection");
  let last = await readStream(
    eventsUrl,
    0,
    (id, data) => take(id, data) && id < 5,
  );
  console.log(`  dropped after id ${last}`);

  console.log(
    "\n== 2. reconnect with Last-Event-ID; the turn is paused on an approval",
  );
  let approval: Part | undefined;
  last = await readStream(eventsUrl, last, (id, data) => {
    const more = take(id, data);
    if (seen.get(id)?.type === "tool-approval-request") approval = seen.get(id);
    return more && !approval;
  });
  console.log(
    `  waiting for a person: ${approval?.approvalId} (${approval?.reason})`,
  );

  console.log(
    "\n== 3. the person approves; the client listens again from where it was",
  );
  const listening = readStream(eventsUrl, last, take);
  await fetch(`${base}/turns/${turnId}/approvals/${approval?.approvalId}`, {
    method: "POST",
    body: JSON.stringify({
      approved: true,
      note: "Approved by finance; original card only",
    }),
  });
  last = await listening;

  const text = [...seen.values()]
    .filter((p) => p.type === "text-delta")
    .map((p) => p.delta)
    .join("");
  console.log(`\nreassembled reply: ${JSON.stringify(text)}`);
  console.log(
    `events received: ${seen.size}; ids 1 to ${last}, no gaps: ${[...seen.keys()].every((k, i) => k === i + 1)}`,
  );
  server.close();
}
// #endregion session

if (import.meta.url === `file://${process.argv[1]}`) await main();
