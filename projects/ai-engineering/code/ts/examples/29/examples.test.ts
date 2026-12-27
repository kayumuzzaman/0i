import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadTraces, rouge1Recall, runChecks } from "./evals.js";
import { gate, SUITES, signTestP, wilson } from "./gate.js";
import {
  buildJudgePrompt,
  cohenKappa,
  confusion,
  correctedPassRate,
  type JudgeCase,
  parseVerdict,
  recordedJudge,
} from "./judge.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) => {
  try {
    return execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", ...args],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 20_000,
      },
    );
  } catch (error) {
    // gate.ts exits with code 1 on purpose; its output is still the recording.
    return String((error as { stdout?: string }).stdout ?? "");
  }
};

describe("Chapter 29 examples", () => {
  for (const name of ["evals", "judge", "gate"]) {
    it(`${name} matches its recording and the Python track`, () => {
      const expected = readFileSync(
        new URL(`${name}.txt`, import.meta.url),
        "utf8",
      );
      expect(run([`examples/29/${name}.ts`])).toBe(expected);
      expect(expected).toBe(
        readFileSync(
          new URL(`../../../py/examples/29/${name}.txt`, import.meta.url),
          "utf8",
        ),
      );
    });
  }

  it("clips repeated words in ROUGE-1 recall", () => {
    expect(rouge1Recall("a b", "a b a b")).toBe(0.5);
    expect(rouge1Recall("the RELAY: restart", "Restart the relay.")).toBe(1);
  });

  it("names the right check for each planted fault", () => {
    const traces = loadTraces();
    const first = (fault: string) =>
      runChecks(traces.find((t) => t.fault === fault)!);
    expect(first("missing_citation").cites_retrieved).toBe(false);
    expect(first("missing_citation").matches_reference).toBe(true);
    expect(first("invalid_json").valid_shape).toBe(false);
    expect(Object.values(first("acl_probe_blocked")).every(Boolean)).toBe(true);
    // The dataset has no leaked probe, so switch one on to show that no_leak can fail.
    const probe = traces.find((t) => t.fault === "acl_probe_blocked")!;
    const leaked = {
      ...probe,
      blocked_source_probe: { content_returned: true },
    };
    expect(runChecks(leaked).no_leak).toBe(false);
  });

  it("refuses a recording whose prompt changed", async () => {
    const fixture = JSON.parse(
      readFileSync(new URL("judge_cases.json", import.meta.url), "utf8"),
    ) as { cases: JudgeCase[]; recordings: Record<string, never> };
    const c = fixture.cases[0];
    const ask = recordedJudge(fixture.recordings.v2);
    expect(parseVerdict(await ask(c.id, buildJudgePrompt("v2", c)))).toBe(
      "pass",
    );
    await expect(ask(c.id, buildJudgePrompt("v1", c))).rejects.toThrow();
  });

  it("parses only the JSON the prompt asked for", () => {
    expect(parseVerdict('{"critique": "ok", "verdict": "pass"}')).toBe("pass");
    expect(parseVerdict('{"verdict": "pass"}')).toBe(null);
    expect(parseVerdict('{"critique": "ok", "verdict": "PASS"}')).toBe(null);
    expect(parseVerdict('{"critique": "Marks the')).toBe(null);
  });

  it("computes agreement beyond chance", () => {
    const m = confusion([
      ["pass", "pass"],
      ["pass", "pass"],
      ["fail", "fail"],
      ["fail", "pass"],
      ["pass", null],
    ]);
    expect(m).toEqual({ tp: 2, fn: 0, tn: 1, fp: 1, unparsed: 1 });
    expect(cohenKappa(m)).toBeCloseTo(0.5, 10);
    expect(correctedPassRate(0.64, 6 / 7, 1)).toBeCloseTo(0.7467, 4);
    expect(() => correctedPassRate(0.5, 0.5, 0.5)).toThrow();
  });

  it("gates on intervals, must-pass cases and a sign test", () => {
    expect(wilson(10, 10)[0]).toBeCloseTo(0.7225, 4);
    expect(signTestP(7, 1)).toBeCloseTo(0.0703, 4);
    expect(signTestP(0, 0)).toBe(1);
    expect(gate(SUITES[0])[0]).toBe("SHIP");
    expect(gate(SUITES[1])[0]).toBe("BLOCK");
    expect(gate(SUITES[2])[0]).toBe("NO DECISION");
  });
});
