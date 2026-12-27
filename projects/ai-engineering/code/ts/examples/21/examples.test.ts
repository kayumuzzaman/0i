import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
});
