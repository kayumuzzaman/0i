/** Tests for the real, provider-driven Chapter 17 workflow patterns. */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  CHAIN_TURNS,
  EVAL_TURNS,
  RecordedWorkflowProvider,
  ROUTING_TURNS,
  routeTicket,
  runEvaluatorOptimizerDemo,
  runIncidentChain,
} from "./patterns.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

test("patterns example matches its recording and the Python track", () => {
  const expected = readFileSync(
    new URL("patterns.txt", import.meta.url),
    "utf8",
  );
  expect(run(["examples/17/patterns.ts"])).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL("../../../py/examples/17/patterns.txt", import.meta.url),
      "utf8",
    ),
  );
});

test("patterns example covers chaining, routing, and evaluator-optimizer", () => {
  const out = run(["examples/17/patterns.ts"]);
  expect(out).toContain("1. Prompt Chaining: Incident Intake");
  expect(out).toContain("Extracted Service: auth-service");
  expect(out).toContain("2. Routing: Dynamic Dispatch");
  expect(out).toContain("Route: billing (handled by BillingHandler)");
  expect(out).toContain("3. Evaluator-Optimizer: Self-Correction Loop");
  expect(out).toContain("Converged in 2 iterations.");
});

test("each pattern makes recorded provider calls instead of keyword matching", async () => {
  const chainProvider = new RecordedWorkflowProvider(CHAIN_TURNS);
  const chain = await runIncidentChain(
    { id: "X", title: "anything", rawText: "anything" },
    chainProvider,
  );
  expect(chain.service).toBe("auth-service");
  expect(chainProvider.calls).toHaveLength(2);
  // The second call carries the first recorded result: a genuine chain.
  expect(JSON.stringify(chainProvider.calls[1])).toContain("auth-service");

  const routingProvider = new RecordedWorkflowProvider(ROUTING_TURNS);
  const routed = await routeTicket(
    { id: "T", message: "completely unrecognised wording" },
    routingProvider,
  );
  expect(routed.route).toBe("billing");
  expect(routingProvider.calls).toHaveLength(1);

  const evalProvider = new RecordedWorkflowProvider(EVAL_TURNS);
  const steps = await runEvaluatorOptimizerDemo(evalProvider);
  expect(steps).toHaveLength(2);
  expect(evalProvider.calls).toHaveLength(4);
});

test("MUTATION: a provider with no recorded turn fails closed", async () => {
  const provider = new RecordedWorkflowProvider([]);
  await expect(
    routeTicket({ id: "T", message: "anything" }, provider),
  ).rejects.toThrow(/Unparseable recorded model response/);
});

test("workflows match their recording and the Python track", async () => {
  const { main } = await import("./workflows.ts");
  const ts = readFileSync(
    new URL("./workflows.txt", import.meta.url),
    "utf-8",
  ).trim();
  const py = readFileSync(
    new URL("../../../py/examples/17/workflows.txt", import.meta.url),
    "utf-8",
  ).trim();
  expect((await main()).join("\n")).toBe(ts);
  expect(py).toBe(ts);
});

test("the Tree of Thoughts search matches its recording and the Python track", async () => {
  const { main } = await import("./tot.ts");
  const ts = readFileSync(
    new URL("./tot.txt", import.meta.url),
    "utf-8",
  ).trim();
  const py = readFileSync(
    new URL("../../../py/examples/17/tot.txt", import.meta.url),
    "utf-8",
  ).trim();
  expect(main().join("\n")).toBe(ts);
  expect(py).toBe(ts);
});
