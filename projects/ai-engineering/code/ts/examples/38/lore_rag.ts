/**
 * Chapter 38 example: the four mechanisms of Lore v0 and v1, small enough to read.
 *
 * 1. A signed, scoped, expiring session token (HMAC-SHA256 over a base64url payload).
 * 2. Access-filtered retrieval: the tenant and the groups are checked before ranking.
 * 3. An append-only event buffer with cursor replay, written as SSE frames.
 * 4. A recorded provider keyed by a hash of the exact request.
 *
 * Everything is computed here; no model runs and nothing goes over the network. The
 * capstone's v0 and v1 (code/ts/capstone) do the same things behind an HTTP service.
 * Run: node examples/38/lore_rag.ts (Node 22 strips the types), or pnpm tsx.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// #region token
export interface Session {
  userId: string;
  tenantId: string;
  groups: string[];
  scopes: string[];
  exp: number;
}

const KEY = "example-signing-key"; // a real service reads its key from a secret store

const sign = (payload: string): string =>
  createHmac("sha256", KEY).update(payload).digest("hex").slice(0, 32);

export function issue(session: Session): string {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `lore.${payload}.${sign(payload)}`;
}

/** null for a token that was changed, signed with another key, or has expired. */
export function verify(token: string, now: number): Session | null {
  const [prefix, payload, mac] = token.split(".");
  if (prefix !== "lore" || !payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  const session = JSON.parse(
    Buffer.from(payload, "base64url").toString("utf8"),
  ) as Session;
  return now > session.exp ? null : session;
}
// #endregion token

// #region retrieval
interface Doc {
  id: string;
  tenantId: string;
  group: string; // "tenant" means everyone in the tenant may read it
  text: string;
}

export const DOCS: Doc[] = [
  {
    id: "sre-01",
    tenantId: "sre",
    group: "tenant",
    text: "Restart the pager service after a failed deploy",
  },
  {
    id: "sre-02",
    tenantId: "sre",
    group: "tenant",
    text: "Deploy freeze runs from Friday noon",
  },
  {
    id: "sre-03",
    tenantId: "sre",
    group: "incidents",
    text: "Root credential rotation after the pager incident",
  },
  {
    id: "sre-04",
    tenantId: "sre",
    group: "tenant",
    text: "The pager rota lives in the on-call sheet",
  },
  {
    id: "pay-01",
    tenantId: "payments",
    group: "tenant",
    text: "Restart the pager bridge for payments alerts",
  },
  {
    id: "pay-02",
    tenantId: "payments",
    group: "tenant",
    text: "Pager escalation for failed card deploys",
  },
];

const words = (text: string): string[] =>
  text.toLowerCase().match(/\w+/g) ?? [];

/** Share of the query's words that the document contains: 0 to 1. */
export function score(query: string, text: string): number {
  const q = words(query);
  const d = new Set(words(text));
  return q.filter((w) => d.has(w)).length / Math.max(1, q.length);
}

const allowed = (doc: Doc, s: Session): boolean =>
  doc.tenantId === s.tenantId &&
  (doc.group === "tenant" || s.groups.includes(doc.group));

/** The right order: drop what this user may not read, then rank, then cut to k. */
export function retrieve(query: string, s: Session, k: number) {
  return DOCS.filter((d) => allowed(d, s))
    .map((d) => ({ id: d.id, score: score(query, d.text) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** The wrong order: rank everything, cut to k, then filter. Results go missing. */
export function retrieveThenFilter(query: string, s: Session, k: number) {
  return DOCS.map((d) => ({ doc: d, score: score(query, d.text) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .filter((r) => allowed(r.doc, s))
    .map((r) => ({ id: r.doc.id, score: r.score }));
}
// #endregion retrieval

// #region events
interface StreamEvent {
  id: number;
  event: string;
  data: string;
}

/** One buffer per user. An id only grows, so a client can say where it stopped. */
export class EventBuffer {
  private readonly buffers = new Map<string, StreamEvent[]>();

  emit(owner: string, event: string, payload: object): StreamEvent {
    const buffer = this.buffers.get(owner) ?? [];
    this.buffers.set(owner, buffer);
    const record = {
      id: buffer.length + 1,
      event,
      data: JSON.stringify(payload),
    };
    buffer.push(record);
    return record;
  }

  since(owner: string, cursor: number): StreamEvent[] {
    return (this.buffers.get(owner) ?? []).filter((e) => e.id > cursor);
  }
}

export const frame = (e: StreamEvent): string =>
  `id: ${e.id}\nevent: ${e.event}\ndata: ${e.data}\n\n`;
// #endregion events

// #region recorded
interface ProviderRequest {
  purpose: string;
  model: string;
  tenantId: string;
  messages: Array<{ role: string; content: string }>;
}

/** The same request gives the same key; any change to it gives another. */
export const providerKey = (request: ProviderRequest): string =>
  createHash("sha256")
    .update(JSON.stringify(request))
    .digest("hex")
    .slice(0, 24);

export function chatRequest(prompt: string, s: Session): ProviderRequest {
  const context = retrieve(prompt, s, 3)
    .map((r, i) => `${DOCS.find((d) => d.id === r.id)?.text} [^${i + 1}]`)
    .join("\n");
  return {
    purpose: "chat",
    model: "lore-local",
    tenantId: s.tenantId,
    messages: [
      { role: "system", content: "Answer using only the supplied context." },
      { role: "user", content: `${prompt}\n\nContext:\n${context}` },
    ],
  };
}
// #endregion recorded

function main(): void {
  const NOW = 1_000_000;
  const alice: Session = {
    userId: "alice",
    tenantId: "sre",
    groups: ["sre"],
    scopes: ["chat:read"],
    exp: NOW + 3600,
  };
  const bob: Session = {
    ...alice,
    userId: "bob",
    groups: ["sre", "incidents"],
  };
  const carol: Session = {
    ...alice,
    userId: "carol",
    tenantId: "payments",
    groups: ["payments"],
  };

  console.log("1. Session tokens");
  const token = issue(alice);
  console.log(
    `   token: ${token.slice(0, 20)}... (${token.length} characters)`,
  );
  console.log(
    `   verify now:             ${verify(token, NOW)?.userId ?? "rejected"}`,
  );
  const forged = issue({ ...alice, groups: ["sre", "incidents"] }).split(
    ".",
  )[1];
  const tampered = `lore.${forged}.${token.split(".")[2]}`;
  console.log(
    `   groups edited:          ${verify(tampered, NOW)?.userId ?? "rejected"}`,
  );
  console.log(
    `   one hour and 1 s later: ${verify(token, NOW + 3601)?.userId ?? "rejected"}`,
  );

  const query = "restart the pager after a failed deploy";
  console.log(`\n2. Retrieval for "${query}" (k = 2)`);
  for (const user of [alice, bob, carol]) {
    const found = retrieve(query, user, 2)
      .map((r) => `${r.id} ${r.score.toFixed(3)}`)
      .join(", ");
    console.log(
      `   ${user.userId.padEnd(6)}(${user.tenantId}, ${user.groups.join("+")}): ${found}`,
    );
  }
  const late = retrieveThenFilter(query, carol, 2);
  console.log(
    `   carol, filtered after the cut:  ${late.map((r) => r.id).join(", ") || "nothing"}`,
  );
  console.log(
    `   carol, filtered before the cut: ${retrieve(query, carol, 2)
      .map((r) => r.id)
      .join(", ")}`,
  );

  console.log("\n3. Events and replay");
  const events = new EventBuffer();
  const owner = JSON.stringify([alice.tenantId, alice.userId]);
  events.emit(owner, "meta", { version: "v1" });
  events.emit(owner, "citation", { marker: "[^1]", docId: "sre-01" });
  events.emit(owner, "token", { token: "Restart the pager service." });
  events.emit(owner, "finish", { reason: "stop" });
  for (const e of events.since(owner, 0)) {
    console.log(`   ${frame(e).trimEnd().split("\n").join(" | ")}`);
  }
  const replay = events.since(owner, 2).map((e) => `${e.id}:${e.event}`);
  console.log(`   after cursor 2: ${replay.join(", ")}`);
  const stranger = JSON.stringify([carol.tenantId, alice.userId]);
  console.log(
    `   same user id, other tenant: ${events.since(stranger, 0).length} events`,
  );

  console.log("\n4. Recorded provider keys");
  const narrow = chatRequest("restart the pager", alice);
  const wide = chatRequest("restart the pager", bob);
  console.log(`   alice's request: ${providerKey(narrow)}`);
  console.log(
    `   alice again:     ${providerKey(chatRequest("restart the pager", alice))}`,
  );
  console.log(`   bob's request:   ${providerKey(wide)}`);
  console.log(
    `   bob's context holds sre-03: ${wide.messages[1]?.content.includes("Root credential")}`,
  );
  console.log(
    "   No model runs here: a request with no recording is an error, not a guess.",
  );
}

// Run the demo only when this file is the program, not when a test imports it.
const entry = process.argv[1];
if (
  entry &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
