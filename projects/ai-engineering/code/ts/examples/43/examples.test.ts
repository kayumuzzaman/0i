import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LoreOperationsExample, runDemo } from "./lore_operations.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 43 Example: Lore Operations (Capstone v7 Operations Core)", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_operations.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/43/lore_operations.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/43/lore_operations.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("enforces tenant quotas and rejects excess consumption", () => {
    const ops = new LoreOperationsExample();
    ops.configureTenant({
      tenantId: "t_test",
      monthlyQuota: 1000,
      tokenRatePer1k: 0.002,
      allowedProviders: ["ollama"],
      requireLocal: true,
    });

    expect(ops.recordUsage("t_test", 600)).toBe(true);
    expect(ops.recordUsage("t_test", 500)).toBe(false);
  });

  it("enforces data locality policies", () => {
    const ops = new LoreOperationsExample();
    ops.registerProvider("local_engine", true);
    ops.registerProvider("cloud_in_our_rack", true);
    ops.registerProvider("openai", false);
    ops.configureTenant({
      tenantId: "t_gov",
      monthlyQuota: 1000,
      tokenRatePer1k: 0.002,
      allowedProviders: [
        "local_engine",
        "cloud_in_our_rack",
        "openai",
        "not_registered",
      ],
      requireLocal: true,
    });

    expect(ops.checkPolicy("t_gov", "local_engine")).toBe(true);
    // The stored flag decides, not the name.
    expect(ops.checkPolicy("t_gov", "cloud_in_our_rack")).toBe(true);
    expect(ops.checkPolicy("t_gov", "openai")).toBe(false);
    expect(ops.checkPolicy("t_gov", "not_registered")).toBe(false);
  });

  it("produces deterministic output matching snapshot", () => {
    const output = runDemo();
    expect(output).toContain(
      "[Quota] tenant_finance: used=2000 remaining=3000 cost=$0.0040 allowed=true",
    );
    expect(output).toContain(
      "[Quota] tenant_finance: request 4000 tokens rejected (quota exceeded)",
    );
    expect(output).toContain(
      "[Canary Route] hash=15 -> model=llama-3.2-canary",
    );
    expect(output).toContain(
      "[Circuit Breaker] Error 3 recorded. Tripped: true (rolled back to llama-3.1-8b)",
    );
    expect(output).toContain(
      "[Migration Gate] baseline=0.8300 candidate=0.8900 delta=+0.0600 approved=true",
    );
  });
});
