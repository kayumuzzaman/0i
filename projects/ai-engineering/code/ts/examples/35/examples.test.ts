import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 60_000,
  });

const NAMES = [
  "config_check",
  "release_gate",
  "deployment_operations",
  "outage_fallback",
  "regression_monitor",
  "health_server",
];

for (const name of NAMES) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/35/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/35/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the release id ignores the key rotation and changes with the prompt", () => {
  const out = run(["examples/35/config_check.ts"]);
  expect(out).toContain("release id: aa71fbd80159 (same release)");
  expect(out).toContain("release id: dd94e14161af");
  expect(out).not.toContain("sk-ant-EXAMPLE0000fakekey");
  expect(out).not.toContain("sk-proj-EXAMPLE9999leaked");
});

test("the gate promotes the new prompt and holds the cheaper model on its billing slice", () => {
  const out = run(["examples/35/release_gate.ts"]);
  expect(out).toContain("decision: PROMOTE to canary");
  expect(out).toContain("slice billing dropped 33.3 points");
  expect(out).toContain("fixed 10, broke 2: p = 0.0386");
});

test("the canary keeps the EU tenant off the US-only candidate and rolls back the bad one", () => {
  const out = run(["examples/35/deployment_operations.ts"]);
  expect(out).toContain(
    "kestrel-eu requests on v3.3.0 (it has no EU endpoint): 0",
  );
  expect(out).toContain("ROLLBACK at 1% (5/60 bad = 8.3%)");
  expect(out).toContain("users who changed release within a stage: 0");
});

test("the breaker cuts the calls to a dead primary", () => {
  const out = run(["examples/35/outage_fallback.ts"]);
  expect(out).toContain("calls sent to the primary: 270; to the secondary: 60");
  expect(out).toContain("calls sent to the primary: 93; to the secondary: 65");
});

test("a status-code monitor never sees an HTTP 200 regression", () => {
  const out = run(["examples/35/regression_monitor.ts"]);
  expect(out).toContain("page (1h/5m > 14.4)        fired at day 1 06:28");
  expect(out.split("-- HTTP errors only")[1]).not.toContain("fired at");
});

test("after the cooldown the breaker lets one probe through", async () => {
  const { Breaker } = await import("./outage_fallback.ts");
  const breaker = new Breaker(1, 30);
  breaker.failure(0);
  expect([1, 2, 3, 4].map(() => breaker.allow(31))).toEqual([
    true,
    false,
    false,
    false,
  ]);
  breaker.failure(32);
  expect([1, 2].map(() => breaker.allow(63))).toEqual([true, false]);
  breaker.success(64);
  expect([1, 2].map(() => breaker.allow(65))).toEqual([true, true]);
});
