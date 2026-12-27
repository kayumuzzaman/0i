/**
 * Lab 11's recorded session: two sessions over one memory file, a forget, and
 * a look at what the packer put in the window. Offline by default. With `LIVE=1`
 * the assistant's replies in session 2 and after the forget come from a local model
 * (`shared/live`) that sees only the remembered facts the store recalled for that
 * turn; the memory, the recall and the packing are unchanged.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveProvider } from "../../shared/live/index.ts";
import {
  AFTER_FORGET,
  FIRST_SESSION,
  FIXED_DATE,
  FORGET_REQUEST,
  PROVENANCE,
  SECOND_DATE,
  SECOND_SESSION,
  type Source,
  type Turn,
} from "./chat.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const { MemoryStore, packContext } = args.includes("--solution")
  ? await import("./solution/index.ts")
  : await import("./starter/index.ts");

/** The recorded reply, or with `LIVE=1` a local model's, given only the recalled facts. */
function replyFor(
  said: string,
  recorded: string,
  memories: readonly { text: string }[],
): string {
  const live = liveProvider();
  if (!live) return recorded;
  const facts =
    memories.map((m) => `- ${m.text}`).join("\n") || "(nothing remembered)";
  return live
    .chatSync([
      {
        role: "system",
        content: `You are a chat assistant with a memory. Answer in one sentence, using only these remembered facts about the user:\n${facts}`,
      },
      { role: "user", content: said },
    ])
    .text.trim();
}

/** A scratch folder, so the run leaves nothing behind in the repository. */
const folder = mkdtempSync(join(tmpdir(), "lab11-"));
const path = join(folder, "memory.json");

const clock = (date: string) => () => date;

/** The sources one turn of the chat would put in the window. */
function sourcesFor(
  question: string,
  facts: { id: string; text: string }[],
): Source[] {
  const sources: Source[] = [
    {
      id: "question",
      origin: "user",
      text: question,
      priority: 100,
      required: true,
    },
  ];
  for (const fact of facts) {
    sources.push({
      id: fact.id,
      origin: "memory",
      text: fact.text,
      priority: 10,
    });
  }
  return sources;
}

console.log(PROVENANCE);
console.log("");

try {
  // Session one: the user tells the assistant three things.
  const first = new MemoryStore({ path, now: clock(FIXED_DATE) });
  console.log("session 1 (2026-11-21): three facts remembered");
  for (const fact of FIRST_SESSION) {
    const memory = first.remember("sam", fact.text, fact.kind);
    console.log(`  ${memory.id}  ${memory.kind.padEnd(11)} ${memory.text}`);
  }
  console.log("");

  // Session two: a new store over the same file. The facts are still there.
  const second = new MemoryStore({ path, now: clock(SECOND_DATE) });
  console.log("session 2 (2026-11-23): a new store over the same file");
  console.log(
    `  remembered: ${
      second
        .list("sam")
        .map((m) => m.id)
        .join(", ") || "(none)"
    }`,
  );
  console.log("");

  for (const turn of SECOND_SESSION as Turn[]) {
    const recalled = second.recall("sam", turn.query);
    console.log(`you: ${turn.said}`);
    console.log(
      `assistant: ${replyFor(turn.said, turn.reply, recalled.memories)}`,
    );
    const packed = packContext(sourcesFor(turn.said, recalled.memories), 200);
    console.log(
      `  window: ${packed.tokens} tokens  packed ${packed.packed.map((p) => p.id).join(", ") || "(nothing)"}` +
        `  dropped ${packed.dropped.map((d) => `${d.id}:${d.reason}`).join(", ") || "(nothing)"}`,
    );
  }
  console.log("");

  // The forget.
  console.log(`you: ${FORGET_REQUEST.said}`);
  const target = second.recall("sam", FORGET_REQUEST.query).memories[0];
  if (target) {
    const removed = second.forget("sam", target.id);
    // Lowercase, so the two languages print the same line.
    console.log(`  forgot ${target.id}: ${removed ? "true" : "false"}`);
  }
  console.log(`assistant: ${FORGET_REQUEST.reply}`);
  console.log("");

  for (const turn of AFTER_FORGET as Turn[]) {
    const recalled = second.recall("sam", turn.query);
    console.log(`you: ${turn.said}`);
    console.log(
      `assistant: ${replyFor(turn.said, turn.reply, recalled.memories)}`,
    );
    console.log(
      `  memories in hand: ${recalled.memories.map((m) => m.id).join(", ") || "(none)"}`,
    );
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
