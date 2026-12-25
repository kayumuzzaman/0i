import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LoreAgent } from "./lore_agent.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 39 Example: Lore Agent & Idempotency", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_agent.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/39/lore_agent.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/39/lore_agent.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("executes read tools directly and performs dry run simulations", () => {
    const agent = new LoreAgent();
    agent.registerTool({
      name: "scale_replicas",
      description: "Scale replica count",
      requiresApproval: true,
      execute: (args, dryRun) =>
        dryRun
          ? `[DRY-RUN] scale ${args.target} to ${args.count}`
          : `Scaled to ${args.count}`,
    });

    const res = agent.executeAction(
      "scale_replicas",
      { target: "api", count: 5 },
      undefined,
      true,
    );
    expect(res.result).toContain("[DRY-RUN]");
    expect(res.executed).toBe(false);
    expect(res.fromCache).toBe(false);
  });

  /** An agent with one gated tool; `calls` holds the arguments of each real run. */
  function gatedAgent() {
    const agent = new LoreAgent();
    const calls: Record<string, unknown>[] = [];
    agent.registerTool({
      name: "drop",
      description: "Drop a database",
      requiresApproval: true,
      execute: (args) => {
        calls.push(args);
        return `Dropped ${args.db}`;
      },
    });
    return { agent, calls };
  }

  it("refuses a tool that requires approval until these arguments are approved", () => {
    const { agent, calls } = gatedAgent();
    const refused = agent.executeAction("drop", { db: "prod" }, "k1");
    expect(refused.executed).toBe(false);
    expect(refused.result).toContain("[REFUSED]");

    // An approval for other arguments does not count.
    agent.approve("drop", { db: "staging" });
    expect(agent.executeAction("drop", { db: "prod" }, "k1").executed).toBe(
      false,
    );
    expect(calls).toEqual([]);

    agent.approve("drop", { db: "prod" });
    const done = agent.executeAction("drop", { db: "prod" }, "k1");
    expect(done).toEqual({
      executed: true,
      result: "Dropped prod",
      fromCache: false,
    });

    // The approval is used up: a new key needs a new approval.
    expect(agent.executeAction("drop", { db: "prod" }, "k2").executed).toBe(
      false,
    );
    expect(calls).toEqual([{ db: "prod" }]);
  });

  it("refuses an idempotency key that comes back with other arguments", () => {
    const { agent, calls } = gatedAgent();
    agent.approve("drop", { db: "prod", force: true });
    agent.executeAction("drop", { db: "prod", force: true }, "k");
    agent.approve("drop", { db: "other" });
    expect(() => agent.executeAction("drop", { db: "other" }, "k")).toThrow(
      /different payload/,
    );
    // The order of the keys does not make another payload.
    const replay = agent.executeAction(
      "drop",
      { force: true, db: "prod" },
      "k",
    );
    expect(replay.fromCache).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("deduplicates repeated mutations using idempotency keys", () => {
    const agent = new LoreAgent();
    let counter = 0;
    agent.registerTool({
      name: "charge_customer",
      description: "Bill customer credit card",
      requiresApproval: true,
      execute: (args) => {
        counter++;
        return `Charged $${args.amount} (tx #${counter})`;
      },
    });

    const key = "tx-key-8899";
    agent.approve("charge_customer", { amount: 50 });
    const res1 = agent.executeAction("charge_customer", { amount: 50 }, key);
    expect(res1.result).toBe("Charged $50 (tx #1)");
    expect(res1.fromCache).toBe(false);

    // Duplicate call with same key
    const res2 = agent.executeAction("charge_customer", { amount: 50 }, key);
    expect(res2.result).toBe("Charged $50 (tx #1)");
    expect(res2.fromCache).toBe(true);
    expect(counter).toBe(1);
  });
});
