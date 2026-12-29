import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  audit,
  type Call,
  match,
  measuredPassPowerK,
  mulberry32,
  passAtK,
  passHatK,
  runTrial,
  Sandbox,
  TASKS,
} from "./agent_eval.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });
const call = (tool: string, args: Record<string, string>): Call => ({
  tool,
  args: Object.entries(args),
});

describe("Chapter 30 example", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("agent_eval.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/30/agent_eval.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/30/agent_eval.txt", import.meta.url),
        "utf8",
      ),
    );
  });

  it("draws the same numbers as the Python generator", () => {
    const rng = mulberry32(42);
    expect([rng(), rng()].map((x) => x.toFixed(10))).toEqual([
      "0.6011037519",
      "0.4482905590",
    ]);
  });

  it("gives every trial its own sandbox", () => {
    const first = new Sandbox();
    first.call("update_ticket", { id: "INC-101", status: "closed" });
    expect(new Sandbox().tickets["INC-101"].status).toBe("open");
  });

  it("grades the end state, not the final message", () => {
    const t2 = TASKS[1];
    const failed = Array.from({ length: 20 }, (_, j) => runTrial(t2, j)).find(
      (tr) => !tr.passed,
    );
    expect(failed?.message.startsWith("Done")).toBe(true);
    expect(failed?.falseClaim).toBe(true);
  });

  it("audits the trajectory rules", () => {
    expect(
      audit([call("update_ticket", { id: "INC-1", status: "closed" })]),
    ).toEqual(["write_before_read"]);
    const s = call("search_docs", { query: "x" });
    expect(audit([call("get_ticket", { id: "INC-1" }), s, s, s])).toEqual([
      "loop",
    ]);
    expect(audit([call("issue_refund", { order: "ORD-9" })])).toEqual([
      "forbidden_tool",
    ]);
    expect(
      audit(
        Array.from({ length: 9 }, (_, i) =>
          call("search_docs", { query: `q${i}` }),
        ),
      ),
    ).toEqual(["budget"]);
  });

  it("uses the unbiased estimators", () => {
    expect(passHatK([[8, 7]], 8)).toBe(0);
    expect(passHatK([[8, 8]], 8)).toBe(1);
    expect(passHatK([[5, 4]], 2)).toBeCloseTo(0.6, 10);
    expect(passAtK([[5, 1]], 2)).toBeCloseTo(0.4, 10);
  });

  it("measures pass^k only when there are at least k trials", () => {
    expect(measuredPassPowerK(5, 5, 5)).toBe(1);
    expect(measuredPassPowerK(6, 5, 5)).toBeCloseTo(1 / 6, 10);
    expect(measuredPassPowerK(2, 2, 5)).toBeNull();
    expect(() => passHatK([[2, 2]], 5)).toThrow(RangeError);
    expect(() => passAtK([[2, 2]], 5)).toThrow(RangeError);
  });

  it("matches trajectories in four modes", () => {
    const ref = [call("a", {}), call("b", {})];
    expect(match([call("b", {}), call("a", {})], ref, "strict")).toBe(false);
    expect(match([call("b", {}), call("a", {})], ref, "unordered")).toBe(true);
    expect(match([call("a", {})], ref, "subset")).toBe(true);
    expect(
      match([call("a", {}), call("c", {}), call("b", {})], ref, "superset"),
    ).toBe(true);
  });
});
