import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSandbox, type Sandbox, tokenize } from "./index.ts";

const open: Sandbox[] = [];
function sandbox(options: Parameters<typeof createSandbox>[0] = {}): Sandbox {
  const created = createSandbox(options);
  open.push(created);
  return created;
}
afterEach(() => {
  while (open.length) open.pop()?.close();
});

describe("shared process sandbox (TS)", () => {
  it("tokenises without shell semantics", () => {
    expect(tokenize(`python3 -c "print('hi there')"`)).toEqual([
      "python3",
      "-c",
      "print('hi there')",
    ]);
    expect(tokenize("echo ok; rm -rf /tmp/x")).toEqual([
      "echo",
      "ok;",
      "rm",
      "-rf",
      "/tmp/x",
    ]);
  });

  it("runs a real child with stdin in a fresh workdir", async () => {
    const box = sandbox();
    box.writeFile(
      "analysis.py",
      [
        "import json, sys",
        "nums = json.loads(sys.stdin.read())",
        "print(json.dumps({'mean': sum(nums) / len(nums), 'count': len(nums)}, separators=(',', ':')))",
        "",
      ].join("\n"),
    );
    const res = await box.run(
      { argv: ["python3", "analysis.py"] },
      "[5,10,15,20,25,30,35,40,45,50]",
    );
    expect(res.exitCode).toBe(0);
    expect(res.stdout.trim()).toBe('{"mean":27.5,"count":10}');
    expect(box.listFiles()).toContain("analysis.py");
    expect(res.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("rejects binaries that are not on the allowlist", async () => {
    const res = await sandbox().run("rm -rf /tmp/victim");
    expect(res.exitCode).toBe(126);
    expect(res.stderr).toContain("PermissionDenied");
    expect(res.stderr).toContain("'rm'");
  });

  it("never interprets chained destructive commands", async () => {
    const box = sandbox();
    box.writeFile("keep.txt", "keep me");
    const first = await box.run("echo ok; rm -f keep.txt");
    const second = await box.run("echo ok && rm -f keep.txt");
    const third = await box.run("echo ok | rm -f keep.txt");
    expect(first.exitCode).toBe(0);
    expect(first.stdout).toContain("ok; rm -f keep.txt");
    expect(second.stdout).toContain("ok && rm -f keep.txt");
    expect(third.stdout).toContain("ok | rm -f keep.txt");
    expect(box.fileExists("keep.txt")).toBe(true);
    expect(box.readFile("keep.txt")).toBe("keep me");
  });

  it("kills a sleeping process at the hard deadline", async () => {
    const box = sandbox({ timeoutMs: 200 });
    const res = await box.run({
      argv: ["python3", "-c", "import time; time.sleep(10)"],
    });
    expect(res.exitCode).toBe(124);
    expect(res.stderr).toContain(
      "ExecutionTimedOut: command exceeded 200ms ceiling",
    );
    expect(res.durationMs).toBeLessThan(1500);
  });

  it("kills a runaway output flood at the byte ceiling", async () => {
    const box = sandbox({ maxOutputBytes: 64 });
    const res = await box.run({
      argv: ["python3", "-c", "while True: print('x' * 1000)"],
    });
    expect(res.exitCode).toBe(125);
    expect(res.stderr).toContain(
      "OutputLimit: captured output exceeded 64 bytes",
    );
    expect(res.stdout.length).toBeLessThanOrEqual(64);
  });

  it("counts bytes, not characters, against the output ceiling", async () => {
    const box = sandbox({ maxOutputBytes: 64 });
    // 40 characters of three bytes each are 120 bytes.
    const flood = await box.run({
      argv: ["python3", "-c", "print('€' * 40)"],
    });
    expect(flood.exitCode).toBe(125);
    expect(flood.stdout).toBe("€".repeat(21)); // 63 bytes: no half character at the cut
    const small = await box.run({
      argv: ["python3", "-c", "print('€' * 21, end='')"],
    });
    expect(small.exitCode).toBe(0);
    expect(small.stdout).toBe("€".repeat(21));
  });

  // The kernel Seatbelt profile exists only on macOS; elsewhere the sandbox is
  // process-only (see Chapter 22), so these two guarantees are macOS-only.
  it.skipIf(process.platform !== "darwin")(
    "denies writes outside the workdir",
    async () => {
      const box = sandbox({ timeoutMs: 2000 });
      const outside = mkdtempSync(join(tmpdir(), "aieb-outside-"));
      const victim = join(outside, "victim.txt");
      writeFileSync(victim, "unchanged");
      try {
        if (process.platform === "darwin")
          expect(box.enforcement).toBe("seatbelt");
        const code = `open(${JSON.stringify(victim)}, 'w').write('pwned')`;
        const res = await box.run({ argv: ["python3", "-c", code] });
        expect(res.exitCode).not.toBe(0);
        expect(readFileSync(victim, "utf-8")).toBe("unchanged");
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform !== "darwin")(
    "denies network egress even to a local listener",
    async () => {
      const box = sandbox({ timeoutMs: 2000 });
      const server = createServer((socket) => socket.end());
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        throw new Error("no test port");
      }
      try {
        const code = [
          "import socket",
          `s = socket.create_connection(('127.0.0.1', ${address.port}), 0.5)`,
          "print('CONNECTED')",
          "s.close()",
        ].join("; ");
        const res = await box.run({ argv: ["python3", "-c", code] });
        expect(res.stdout).not.toContain("CONNECTED");
      } finally {
        server.close();
      }
    },
  );

  it("passes only a minimal environment", async () => {
    const box = sandbox({ env: { SANDBOX_TAG: "tagged" } });
    const res = await box.run({
      argv: [
        "python3",
        "-c",
        "import os; print(os.environ['HOME']); print(os.environ['SANDBOX_TAG'])",
      ],
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout.split("\n")).toEqual([box.workdir, "tagged", ""]);
  });

  it("refuses helper paths that escape the workdir", () => {
    const box = sandbox();
    expect(() => box.writeFile("../escape.txt", "no")).toThrow(/escapes/);
    expect(() => box.readFile("/etc/passwd")).toThrow(/relative/);
  });

  it("does not follow a link that the sandboxed code made out of the workdir", async () => {
    const box = sandbox();
    const outside = mkdtempSync(join(tmpdir(), "outside-"));
    writeFileSync(join(outside, "secret.txt"), "host secret");
    const made = await box.run({
      argv: [
        "node",
        "-e",
        `for (const [target, name] of ${JSON.stringify([
          [join(outside, "secret.txt"), "file"],
          [outside, "folder"],
          [join(outside, "new.txt"), "dangling"],
          ["loop", "loop"],
        ])}) fs.symlinkSync(target, name)`,
      ],
    });
    expect(made.exitCode).toBe(0);

    expect(() => box.readFile("file")).toThrow(/escapes/);
    expect(() => box.readFile("folder/secret.txt")).toThrow(/escapes/);
    expect(() => box.writeFile("file", "changed")).toThrow(/escapes/);
    expect(() => box.writeFile("folder/deep/new.txt", "x")).toThrow(/escapes/);
    expect(() => box.writeFile("dangling", "x")).toThrow(/escapes/);
    expect(() => box.deleteFile("folder/secret.txt")).toThrow(/escapes/);
    expect(() => box.fileExists("file")).toThrow(/escapes/);
    expect(() => box.readFile("loop")).toThrow();
    expect(readdirSync(outside)).toEqual(["secret.txt"]);
    expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe(
      "host secret",
    );
    rmSync(outside, { recursive: true });

    // A link that stays inside is an ordinary file.
    box.writeFile("real/data.txt", "inside");
    await box.run({
      argv: ["node", "-e", "fs.symlinkSync('real', 'alias')"],
    });
    expect(box.readFile("alias/data.txt")).toBe("inside");
  });

  it("keeps the time limit while input is written and when a child leaves the group", async () => {
    const box = sandbox({ timeoutMs: 300, allowedCommands: ["node"] });
    // A program that never reads its input.
    const neverReads = await box.run(
      { argv: ["node", "-e", "setTimeout(() => {}, 6000)"] },
      "x".repeat(300_000),
    );
    expect(neverReads.exitCode).toBe(124);
    expect(neverReads.durationMs).toBeLessThan(2000);
    // A grandchild in its own session survives the kill and keeps the output pipe open.
    const left = await box.run({
      argv: [
        "node",
        "-e",
        `require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 4000)"], { detached: true, stdio: "inherit" }); setTimeout(() => {}, 6000)`,
      ],
    });
    expect(left.exitCode).toBe(124);
    expect(left.durationMs).toBeLessThan(2000);
  });
});
