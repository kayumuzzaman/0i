import { execSync, spawnSync } from "node:child_process";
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

// The namespace example needs unprivileged user namespaces and libseccomp. Some
// Linux systems refuse the first (Ubuntu's AppArmor rule, section 22.2); the
// example then prints "Not run here", and this test is skipped rather than failed.
const PROBE_ENV = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
const canIsolate =
  process.platform === "linux" &&
  spawnSync(
    "unshare",
    [
      "--user",
      "--map-root-user",
      "--net",
      "--pid",
      "--fork",
      "--mount",
      "--mount-proc",
      "true",
    ],
    { env: PROBE_ENV },
  ).status === 0 &&
  spawnSync(
    "python3",
    [
      "-I",
      "-c",
      "import ctypes.util, sys; sys.exit(0 if ctypes.util.find_library('seccomp') else 1)",
    ],
    { env: PROBE_ENV },
  ).status === 0;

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

  it("records the Linux run of the shared sandbox in both tracks", () => {
    const linux = readFileSync(
      new URL("./sandbox.linux.txt", import.meta.url),
      "utf-8",
    );
    expect(linux).toBe(
      readFileSync(
        new URL("../../../py/examples/22/sandbox.linux.txt", import.meta.url),
        "utf-8",
      ),
    );
    if (process.platform === "linux") {
      expect(
        execSync("tsx examples/22/sandbox.ts", {
          cwd: root,
          encoding: "utf-8",
        }),
      ).toBe(linux);
    }
  });

  it.skipIf(!canIsolate)(
    "runs the namespace and seccomp example and matches both recordings",
    () => {
      const recorded = readFileSync(
        new URL("./isolate.txt", import.meta.url),
        "utf-8",
      );
      expect(recorded).toBe(
        readFileSync(
          new URL("../../../py/examples/22/isolate.txt", import.meta.url),
          "utf-8",
        ),
      );
      expect(
        execSync("tsx examples/22/isolate.ts", {
          cwd: root,
          encoding: "utf-8",
          timeout: 120_000,
        }),
      ).toBe(recorded);
    },
  );
});
