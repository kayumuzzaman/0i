/**
 * EXAMPLE: an overnight triage run that is killed for real, then resumes from disk.
 *
 * The parent starts a worker as a separate OS process. The worker writes a
 * plan, then works through it, posting one draft per issue to an approval inbox
 * (the "downstream" service) and appending each finished step to a journal.
 * All three live in files in a fresh temporary folder, the way a real worker
 * would use a volume or a database. The first run kills itself with SIGKILL
 * just after the third draft is posted and before the journal records it: the
 * crash window. The second run reads the plan and the journal, skips what is
 * recorded, repeats the unrecorded step (the inbox drops the repeat because it
 * carries the same idempotency key) and applies a steering message that
 * arrived between runs.
 *
 * No model is called: the planner's ordering and the draft texts are fixed
 * rules over the synthetic Kestrel issues. The kill, the files and the resume
 * are real.
 *
 * Run it with `pnpm exec tsx examples/21/resume.ts` from `code/ts` (or
 * `node examples/21/resume.ts` on Node 22). The Python twin prints the same
 * lines; both are recorded in `resume.txt`.
 */

import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Write a line straight to stdout, so nothing is lost when the process is killed. */
function say(line = ""): void {
  writeSync(1, `${line}\n`);
}

// #region worker
const ISSUES: Record<string, [string, string]> = {
  "KES-ISSUE-004": ["Deleted subject remains in vector search", "P1"],
  "KES-ISSUE-005": ["Usage invoice appears to count retries", "P2"],
  "KES-ISSUE-008": ["Payment timeout enables a second submit", "P1"],
  "KES-ISSUE-009": ["Report refresh masks a stale watermark", "P3"],
};

type Entry = Record<string, string>;

/** A line counts once its newline is on disk, so a torn last line is skipped. */
function readJsonl(path: string): Entry[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line) as Entry);
}

/** Cut off a torn last line, so the next entry starts on a line of its own. */
function cutTornLine(path: string): void {
  if (!existsSync(path)) return;
  truncateSync(path, readFileSync(path).lastIndexOf("\n") + 1);
}

function appendJsonl(path: string, entry: Entry): void {
  const fd = openSync(path, "a");
  try {
    writeSync(fd, `${JSON.stringify(entry)}\n`);
    fsyncSync(fd); // the line is on disk before we go on
  } finally {
    closeSync(fd);
  }
}

/** The downstream approval inbox. It honours the idempotency key. */
function postDraft(inbox: string, key: string, text: string): string {
  if (readJsonl(inbox).some((entry) => entry.key === key)) {
    return "duplicate dropped by the inbox";
  }
  appendJsonl(inbox, { key, text, status: "pending_approval" });
  return "posted";
}

function worker(folder: string, crashAfter: string | undefined): void {
  const [planFile, journal, inbox, steer] = [
    "plan.json",
    "journal.jsonl",
    "inbox.jsonl",
    "steer.jsonl",
  ].map((name) => join(folder, name));
  cutTornLine(journal);
  let plan: string[];
  if (existsSync(planFile)) {
    plan = JSON.parse(readFileSync(planFile, "utf8")) as string[];
    say(`  plan read from disk: ${plan.length} steps`);
  } else {
    // The planner: severity first, then id. Written once, never recomputed.
    const rank = (id: string) => `${ISSUES[id][1]} ${id}`;
    plan = Object.keys(ISSUES).sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
    writeFileSync(`${planFile}.tmp`, JSON.stringify(plan), { flush: true });
    renameSync(`${planFile}.tmp`, planFile); // the whole plan or none, never half
    say(`  plan written: ${plan.join(", ")}`);
  }
  const done = new Set(
    readJsonl(journal)
      .filter((e) => e.kind === "step")
      .map((e) => e.key),
  );
  const applied = new Set(
    readJsonl(journal)
      .filter((e) => e.kind === "steer")
      .map((e) => e.steer),
  );
  for (const issue of plan) {
    // Steering is read between steps, never in the middle of one.
    for (const message of readJsonl(steer)) {
      if (!applied.has(message.id)) {
        appendJsonl(journal, { kind: "steer", steer: message.id });
        applied.add(message.id);
        say(`  steering applied before ${issue}: ${message.text}`);
      }
    }
    const skipped = new Set(readJsonl(steer).map((m) => m.skip));
    const key = `triage-draft-${issue}`;
    if (done.has(key)) {
      say(`  ${issue}: in journal, skipped`);
      continue;
    }
    if (skipped.has(issue)) {
      appendJsonl(journal, {
        kind: "step",
        key,
        result: "skipped by steering",
      });
      say(`  ${issue}: skipped by steering, recorded`);
      continue;
    }
    const [title, severity] = ISSUES[issue];
    const outcome = postDraft(
      inbox,
      key,
      `[${severity}] ${title}: proposed owner and next step`,
    );
    say(`  ${issue}: draft ${outcome}`);
    if (issue === crashAfter) {
      process.kill(process.pid, "SIGKILL"); // dies before the journal line
    }
    appendJsonl(journal, { kind: "step", key, result: outcome });
  }
}
// #endregion worker

// #region supervisor
const SELF = fileURLToPath(import.meta.url);

function runWorker(folder: string, crashAfter: string | undefined): string {
  const args = [SELF, "--worker", folder, ...(crashAfter ? [crashAfter] : [])];
  const proc = spawnSync(process.execPath, args, {
    encoding: "utf8",
    timeout: 30_000,
  });
  process.stdout.write(proc.stdout);
  if (proc.signal) return `killed by ${proc.signal}`;
  return `exited with code ${proc.status}`;
}

function main(): void {
  const folder = mkdtempSync(join(tmpdir(), "kestrel-night-"));
  try {
    say("Run 1 (the worker will be killed after posting KES-ISSUE-005)");
    say(`  ${runWorker(folder, "KES-ISSUE-005")}`);
    const journal = readJsonl(join(folder, "journal.jsonl"));
    const inbox = readJsonl(join(folder, "inbox.jsonl"));
    say(
      `  after the crash: ${journal.length} journal lines, ${inbox.length} drafts in the inbox`,
    );
    appendJsonl(join(folder, "steer.jsonl"), {
      id: "s1",
      skip: "KES-ISSUE-009",
      text: "skip KES-ISSUE-009, the customer closed it",
    });
    say();
    say("Run 2 (a fresh process, same folder)");
    say(`  ${runWorker(folder, undefined)}`);
    say();
    say("Inbox, one line per draft:");
    for (const entry of readJsonl(join(folder, "inbox.jsonl"))) {
      say(`  ${entry.key}  ${entry.status}`);
    }
    const steps = readJsonl(join(folder, "journal.jsonl")).filter(
      (e) => e.kind === "step",
    );
    say(
      `Journal: ${steps.length} steps recorded; KES-ISSUE-005's draft was posted once although its step ran twice.`,
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
// #endregion supervisor

if (process.argv[2] === "--worker") {
  worker(process.argv[3], process.argv[4]);
} else {
  main();
}
