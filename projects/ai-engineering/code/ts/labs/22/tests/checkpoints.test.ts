import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as SandboxModule from "../solution/sandbox.ts";

const mod = await load<typeof SandboxModule>("sandbox");

const ANALYSIS_SCRIPT = [
  "import csv, json",
  "with open('incidents.csv') as handle:",
  "    minutes = [int(row['minutes']) for row in csv.DictReader(handle)]",
  "print(json.dumps({'meanTTR': sum(minutes) / len(minutes), 'totalResolved': len(minutes)}))",
  "",
].join("\n");

describe("Lab 22: Sandboxes and Permissions", () => {
  it("Checkpoint 1: allowlist, real timeout kill and no shell chaining", async () => {
    const sandbox = new mod.LocalSandbox();
    try {
      const ok = await sandbox.execute({
        argv: ["node", "-e", "console.log(42)"],
      });
      expect(ok.exitCode).toBe(0);
      expect(ok.stdout.trim()).toBe("42");
      expect(ok.timedOut).toBe(false);

      const denied = await sandbox.execute({ argv: ["bash", "-c", "whoami"] });
      expect(denied.exitCode).toBe(126);
      expect(denied.stderr).toContain("PermissionDenied");

      const chained = await sandbox.execute("echo ok; rm -f keep.txt");
      expect(chained.exitCode).toBe(0);
      expect(chained.stdout).toContain("ok; rm -f keep.txt");
    } finally {
      sandbox.close();
    }

    const deadline = new mod.LocalSandbox({ timeoutMs: 150 });
    try {
      const timeout = await deadline.execute({
        argv: ["python3", "-c", "while True: pass"],
      });
      expect(timeout.exitCode).toBe(124);
      expect(timeout.timedOut).toBe(true);

      const flood = await deadline.execute({
        argv: ["python3", "-c", "print('x' * 1000000)"],
      });
      expect(flood.exitCode).toBe(125);
      expect(flood.stderr).toContain("OutputLimit");
    } finally {
      deadline.close();
    }
  });

  it("Checkpoint 2: the analysis agent executes real code and parses real metrics", async () => {
    const sandbox = new mod.LocalSandbox();
    try {
      const agent = new mod.DataAnalysisCodeAgent(sandbox);
      const cred: SandboxModule.EphemeralCredential = {
        token: "tok_neon_ro_123",
        role: "read_only",
        expiresAt: 5000,
      };
      const res = await agent.analyzeIncidents(ANALYSIS_SCRIPT, cred, 1000);
      expect(res.summary).toBe("Analysis complete");
      const metrics = res.result as { meanTTR: number; totalResolved: number };
      expect(metrics.meanTTR).toBe(27.5);
      expect(metrics.totalResolved).toBe(10);
    } finally {
      sandbox.close();
    }
  });

  it("Checkpoint 3: read-only role blocks mutations and expiry", async () => {
    const sandbox = new mod.LocalSandbox();
    try {
      const agent = new mod.DataAnalysisCodeAgent(sandbox);
      const cred: SandboxModule.EphemeralCredential = {
        token: "tok_neon_ro_123",
        role: "read_only",
        expiresAt: 2000,
      };

      await expect(
        agent.analyzeIncidents("DROP TABLE incidents CASCADE", cred, 1000),
      ).rejects.toThrow(
        "PermissionDenied: Read-only credential cannot execute mutations",
      );

      for (const bypass of [
        `import os; os.system("psql -c 'delete from incidents'")`,
        "SELECT 1; delete from incidents",
        "db.update('incidents');",
      ]) {
        await expect(
          agent.analyzeIncidents(bypass, cred, 1000),
        ).rejects.toThrow(
          "PermissionDenied: Read-only credential cannot execute mutations",
        );
      }

      await expect(
        agent.analyzeIncidents(ANALYSIS_SCRIPT, cred, 2500),
      ).rejects.toThrow("CredentialExpired: Token is expired");
    } finally {
      sandbox.close();
    }
  });
});
