import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../..", import.meta.url).pathname;
const tsRecording = readFileSync(
  new URL("./sandbox.txt", import.meta.url),
  "utf-8",
).trim();
const pyRecording = readFileSync(
  new URL("../../../py/examples/22/sandbox.txt", import.meta.url),
  "utf-8",
).trim();

// Steps 5 and 6 (writes outside the workdir, network egress) are blocked by the
// macOS Seatbelt profile. On other systems the sandbox is process-only, as
// Chapter 22 says, so only steps 1-4 of the recording are compared there.
const comparable = (text: string): string =>
  process.platform === "darwin" ? text : text.split("=== 5.")[0].trim();

describe("Chapter 22: Sandbox and isolation examples", () => {
  it("executes the TS example and matches its recording", () => {
    const output = execSync("tsx examples/22/sandbox.ts", {
      cwd: root,
      encoding: "utf-8",
    }).trim();
    expect(comparable(output)).toBe(comparable(tsRecording));
  });

  it("keeps the TS and Python recordings identical (parity)", () => {
    expect(tsRecording).toBe(pyRecording);
  });

  it("executes the Python example and matches the same recording", () => {
    const output = execSync("python3 examples/22/sandbox.py", {
      cwd: root.replace(/code\/ts\/?$/, "code/py"),
      encoding: "utf-8",
    }).trim();
    expect(comparable(output)).toBe(comparable(pyRecording));
  });
});
