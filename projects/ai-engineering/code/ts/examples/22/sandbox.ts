/**
 * Chapter 22 Example: the shared process sandbox (TypeScript track).
 *
 * This is a real OS-process boundary: a child is spawned in a fresh temporary
 * working directory with a restricted environment, an allowlisted binary, no
 * shell, a hard deadline and an output ceiling. On macOS a kernel Seatbelt
 * profile denies writes outside the workdir and denies network access. It is a
 * process sandbox, not a container or a VM: a container/cloud backend is the
 * upgrade for a stronger boundary (see the "Container/cloud upgrade" label on
 * the chapter page).
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSandbox } from "../../shared/sandbox/index.ts";

export const BOUNDARY_LABEL =
  "REAL PROCESS SANDBOX: temp cwd, allowlisted binaries, no shell, hard timeout, capped output";

const ANALYSIS = [
  "import json, sys",
  "numbers = json.loads(sys.stdin.read())",
  "print(json.dumps({'mean': sum(numbers) / len(numbers), 'count': len(numbers)}, separators=(',', ':')))",
  "",
].join("\n");
const INPUT = "[5,10,15,20,25,30,35,40,45,50]";

export async function runSandboxDemo(): Promise<void> {
  const sandbox = createSandbox({ timeoutMs: 300, maxOutputBytes: 64 });
  try {
    console.log(BOUNDARY_LABEL);

    console.log("\n=== 1. Safe data analysis (real subprocess + stdin) ===");
    sandbox.writeFile("analysis.py", ANALYSIS);
    const analysis = await sandbox.run(
      { argv: ["python3", "analysis.py"] },
      INPUT,
    );
    console.log(`Exit code: ${analysis.exitCode}`);
    console.log(`Output: ${analysis.stdout.trim()}`);

    console.log("\n=== 2. Timeout kills the process ===");
    const timeout = await sandbox.run({
      argv: ["python3", "-c", "import time; time.sleep(10)"],
    });
    console.log(`Timed out: ${timeout.exitCode === 124}`);
    console.log(`Error: ${timeout.stderr.trim()}`);

    console.log("\n=== 3. Only allowlisted binaries start ===");
    const denied = await sandbox.run("rm -rf /var/data");
    console.log(`Exit code: ${denied.exitCode}`);
    console.log(`Error: ${denied.stderr.trim()}`);

    console.log("\n=== 4. Runaway output is killed ===");
    const flood = await sandbox.run({
      argv: ["python3", "-c", "while True: print('x' * 1000)"],
    });
    console.log(`Exit code: ${flood.exitCode}`);
    console.log(`Error: ${flood.stderr.trim()}`);

    console.log("\n=== 5. Writes outside the workdir fail ===");
    const outside = mkdtempSync(join(tmpdir(), "aieb-outside-"));
    const victim = join(outside, "victim.txt");
    writeFileSync(victim, "unchanged");
    try {
      const code = `open(${JSON.stringify(victim)}, 'w').write('pwned')`;
      const escapeResult = await sandbox.run({ argv: ["python3", "-c", code] });
      const blocked =
        escapeResult.exitCode !== 0 &&
        readFileSync(victim, "utf-8") === "unchanged";
      console.log(`Write outside workdir blocked: ${blocked}`);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }

    console.log("\n=== 6. Network egress fails ===");
    const server = createServer((socket) => socket.end());
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("No local port for the network check");
    }
    try {
      const code = [
        "import socket",
        `s = socket.create_connection(('127.0.0.1', ${address.port}), 0.5)`,
        "print('CONNECTED')",
        "s.close()",
      ].join("; ");
      const net = await sandbox.run({ argv: ["python3", "-c", code] });
      console.log(
        `Network egress blocked: ${!net.stdout.includes("CONNECTED")}`,
      );
    } finally {
      server.close();
    }
  } finally {
    sandbox.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSandboxDemo().catch(console.error);
}
