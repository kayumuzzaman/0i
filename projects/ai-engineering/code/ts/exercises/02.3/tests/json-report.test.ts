import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { doctorCli, validateReport, renderText } =
  await load<typeof Solution>("index");

const good = {
  name: "node",
  status: "ok",
  detail: "v26.0.0",
  nextStep: "",
};
const report = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  ok: true,
  checks: [good, { ...good, name: "git" }],
  ...over,
});

function env(missing: string[] = []) {
  return {
    async run(cmd: string) {
      return missing.includes(cmd) ? null : { code: 0, stdout: `${cmd} 1.0\n` };
    },
  };
}

it("prints a valid JSON report with --json", async () => {
  const { code, stdout } = await doctorCli(["--json"], env());
  expect(code).toBe(0);
  const parsed = JSON.parse(stdout);
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.ok).toBe(true);
  expect(parsed.checks.map((c: { name: string }) => c.name)).toEqual([
    "node",
    "git",
  ]);
  expect(() => validateReport(parsed)).not.toThrow();
});

it("reports ok=false and exit code 1 when a required tool is missing", async () => {
  const { code, stdout } = await doctorCli(["--json", "ignored"], env(["git"]));
  expect(code).toBe(1);
  const parsed = JSON.parse(stdout);
  expect(parsed.ok).toBe(false);
  expect(parsed.checks[1].status).toBe("missing");
});

it("prints the text report without --json", async () => {
  const { code, stdout } = await doctorCli([], env());
  expect(code).toBe(0);
  expect(stdout).toBe(
    renderText([
      { name: "node", status: "ok", detail: "node 1.0", nextStep: "" },
      { name: "git", status: "ok", detail: "git 1.0", nextStep: "" },
    ]),
  );
});

it("accepts a valid report", () => {
  expect(validateReport(report())).toEqual(report());
});

it("rejects a value that is not an object", () => {
  for (const bad of [null, 3, "x", [], undefined]) {
    expect(() => validateReport(bad)).toThrow(/report/);
  }
});

it("names the path of the problem", () => {
  const badCheck = (over: Record<string, unknown>) =>
    report({ checks: [good, { ...good, ...over }] });
  const cases: Array<[unknown, RegExp]> = [
    [report({ schemaVersion: 2 }), /schemaVersion/],
    [report({ ok: "yes" }), /\bok\b/],
    [report({ checks: {} }), /checks/],
    [report({ extra: 1 }), /extra/],
    [badCheck({ status: "fine" }), /checks\[1\]\.status/],
    [badCheck({ name: "  " }), /checks\[1\]\.name/],
    [badCheck({ detail: 5 }), /checks\[1\]\.detail/],
    [badCheck({ nextStep: null }), /checks\[1\]\.nextStep/],
    [badCheck({ status: "missing", nextStep: "" }), /checks\[1\]\.nextStep/],
    [badCheck({ extra: true }), /checks\[1\]\.extra/],
    [report({ checks: [good, "node"] }), /checks\[1\]/],
  ];
  for (const [value, path] of cases) {
    expect(() => validateReport(value)).toThrow(Error);
    expect(() => validateReport(value)).toThrow(path);
  }
});
