/**
 * Chapter 11's second example: a memory store that remembers across sessions
 * and forgets on request.
 *
 * Run it with `npx tsx examples/11/memory.ts`. The output is recorded in
 * `memory.txt`, and the Python twin prints the same lines.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../../labs/11/solution/index.ts";

const folder = mkdtempSync(join(tmpdir(), "ch11-example-"));
const path = join(folder, "memory.json");
try {
  // #region sessions
  // Session one: three facts, learned in order.
  const first = new MemoryStore({ path, now: () => "2026-11-21" });
  first.remember("sam", "Prefers dark mode.", "semantic");
  first.remember("sam", "Deploys on Fridays.", "procedural");
  first.remember("sam", "Shipped the cache fix last week.", "episodic");
  console.log("session 1 remembered 3 facts");

  // Session two: a new store over the same file. The facts are still there.
  const second = new MemoryStore({ path, now: () => "2026-11-23" });
  console.log(`session 2 sees ${second.list("sam").length} facts`);

  // A query brings back only the facts that match.
  const deploy = second.recall("sam", "deploys");
  console.log(
    `recall "deploys" -> ${deploy.memories.map((m) => m.text).join(" | ")}`,
  );

  // An empty query brings back everything for that user.
  const all = second.recall("sam", "");
  console.log(`recall "" -> ${all.memories.length} facts, newest first:`);
  for (const memory of all.memories) {
    console.log(
      `  ${memory.id}  ${memory.createdAt}  ${memory.kind}  ${memory.text}`,
    );
  }

  // Forgetting really removes the fact, from the list and from the file.
  const target = deploy.memories[0];
  if (target) {
    console.log(`forget ${target.id} -> ${second.forget("sam", target.id)}`);
    console.log(
      `forget ${target.id} again -> ${second.forget("sam", target.id)}`,
    );
  }
  console.log(`session 2 now sees ${second.list("sam").length} facts`);
  console.log(
    `recall "deploys" -> ${second.recall("sam", "deploys").memories.length} facts`,
  );
  // #endregion sessions
} finally {
  rmSync(folder, { recursive: true, force: true });
}
