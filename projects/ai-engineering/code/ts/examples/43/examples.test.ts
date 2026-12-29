import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  bucketOf,
  burnRate,
  Canary,
  guardedCall,
  migrationGate,
  Quota,
  routeAllowed,
  shouldPage,
} from "./lore_operations.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 43 example: operating Lore", () => {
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

  it("refunds a failed call and never calls the provider over quota", () => {
    const quota = new Quota(1000);
    let calls = 0;
    expect(
      guardedCall(quota, 600, () => {
        calls++;
        throw new Error("down");
      }),
    ).toContain("refunded");
    expect(quota.used).toBe(0);
    expect(guardedCall(quota, 1200, () => ++calls)).toContain("429");
    expect(calls).toBe(1);
  });

  it("judges a provider by its stored facts", () => {
    const providers = new Map([
      ["local-ish", { local: false, retainsData: false }],
    ]);
    const policy = {
      allowed: ["local-ish"],
      requireLocal: true,
      zeroRetention: false,
    };
    expect(routeAllowed(policy, "local-ish", providers)).toBe(
      "refused: not local",
    );
    expect(routeAllowed(policy, "unknown", providers)).toContain(
      "not on the tenant's list",
    );
  });

  it("keeps a user in one bucket and trips after consecutive errors only", () => {
    expect(bucketOf("t", "u")).toBe(bucketOf("t", "u"));
    expect(bucketOf("t", "u")).not.toBe(bucketOf("other", "u"));
    const canary = new Canary(100, 2);
    for (const ok of [false, true, false]) canary.record(ok);
    expect(canary.tripped).toBe(false);
    canary.record(false);
    expect(canary.tripped).toBe(true);
    expect(canary.route(0)).toBe("primary");
  });

  it("holds a migration that loses a critical case", () => {
    const gate = migrationGate([0.5, 0.9], [1.0, 0.8], [1], 0.01);
    expect(gate.gain).toBeGreaterThan(0);
    expect(gate.promote).toBe(false);
    expect(migrationGate([0.5, 0.9], [1.0, 0.8], [], 0.01).promote).toBe(true);
  });

  it("pages only when both windows burn fast", () => {
    expect(burnRate(1, 100, 0.99)).toBeCloseTo(1);
    expect(shouldPage([300, 1000], [0, 100], 0.99, 14.4).page).toBe(false);
    expect(shouldPage([300, 1000], [30, 100], 0.99, 14.4).page).toBe(true);
  });
});
