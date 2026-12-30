import { execSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Chapter 21: Durable long-running task examples", () => {
  it("matches its recording and the Python track", () => {
    const recorded = readFileSync(
      new URL("./task.txt", import.meta.url),
      "utf-8",
    ).trim();

    const output = execSync("tsx examples/21/task.ts", {
      cwd: new URL("../..", import.meta.url).pathname,
      encoding: "utf-8",
    }).trim();

    expect(output).toBe(recorded);
  });

  it("kills a real worker process, resumes from disk, and matches both recordings", () => {
    const recorded = readFileSync(
      new URL("./resume.txt", import.meta.url),
      "utf-8",
    );
    const output = execSync("tsx examples/21/resume.ts", {
      cwd: new URL("../..", import.meta.url).pathname,
      encoding: "utf-8",
    });
    expect(output).toBe(recorded);
    expect(output).toContain("killed by SIGKILL");
    expect(recorded).toBe(
      readFileSync(
        new URL("../../../py/examples/21/resume.txt", import.meta.url),
        "utf-8",
      ),
    );
  });

  it("skips a torn last journal line and writes the plan in one piece", () => {
    const folder = mkdtempSync(join(tmpdir(), "kestrel-torn-"));
    try {
      const step = (n: string) =>
        JSON.stringify({
          kind: "step",
          key: `triage-draft-KES-ISSUE-${n}`,
          result: "posted",
        });
      const journal = join(folder, "journal.jsonl");
      const plan = join(folder, "plan.json");
      writeFileSync(`${plan}.tmp`, '["KES-ISS'); // half a plan
      writeFileSync(journal, `${step("004")}\n${step("008").slice(0, 30)}`);
      const output = execSync(
        `tsx examples/21/resume.ts --worker "${folder}"`,
        {
          cwd: new URL("../..", import.meta.url).pathname,
          encoding: "utf-8",
        },
      );
      expect(output).toContain("KES-ISSUE-004: in journal, skipped");
      expect(output).toContain("KES-ISSUE-008: draft posted");
      const keys = readFileSync(journal, "utf-8")
        .trimEnd()
        .split("\n")
        .map((line) => (JSON.parse(line) as { key: string }).key.slice(-3));
      expect(keys).toEqual(["004", "008", "005", "009"]);
      expect(JSON.parse(readFileSync(plan, "utf-8"))).toHaveLength(4);
      expect(existsSync(`${plan}.tmp`)).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
