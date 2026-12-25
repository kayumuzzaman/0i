import { afterEach, describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { MockAgentProvider } from "../../../shared/agents/index.ts";
import { createSandbox, type Sandbox } from "../../../shared/sandbox/index.ts";
import type * as AgentModule from "../solution/agent.ts";

const agentMod = await load<typeof AgentModule>("agent");

const BUGGY = "export function add(a, b) { return a - b; } // BUG!\n";
const TEST_SRC = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { add } from "../src/math.mjs";',
  'test("adds two numbers", () => {',
  "  assert.equal(add(2, 2), 4);",
  "  assert.equal(add(3, 2), 5);",
  "});",
  "",
].join("\n");
const CORRECT_REPLY = [
  "I inspected the failing test. Replace the target file with:",
  "```js",
  "export function add(a, b) { return a + b; }",
  "```",
  "",
].join("\n");
const TEXT_ONLY_REPLY = [
  "The fix returns a + b (see the comment):",
  "```js",
  "export function add(a, b) { return a - b; } // a + b",
  "```",
  "",
].join("\n");
const DIFFERENT_REPLY = [
  "A different but correct implementation:",
  "```js",
  "export function add(a, b) { return b + a; }",
  "```",
  "",
].join("\n");

const open: Sandbox[] = [];
function fixture(): Sandbox {
  const sandbox = createSandbox({ timeoutMs: 3000 });
  open.push(sandbox);
  sandbox.writeFile("src/math.mjs", BUGGY);
  sandbox.writeFile("tests/math.test.mjs", TEST_SRC);
  sandbox.writeFile("package.json", '{\n  "name": "math-lib"\n}\n');
  return sandbox;
}
function provider(reply: string) {
  return new MockAgentProvider([{ role: "assistant", content: reply }]);
}
afterEach(() => {
  while (open.length) open.pop()?.close();
});

describe("Project E Acceptance Tests: Mini Coding Agent", () => {
  it("test_reads_repository_and_inspects_files", () => {
    const sandbox = fixture();
    const agent = new agentMod.MiniCodingAgent({
      sandbox,
      provider: provider(CORRECT_REPLY),
    });
    const files = agent.readRepo();
    expect(files).toContain("package.json");
    expect(files).toContain("src/math.mjs");
    expect(files).toContain("tests/math.test.mjs");
    expect(agent.readFile("src/math.mjs")).toContain("BUG!");
  });

  it("test_solves_bug_and_runs_real_tests_in_sandbox", async () => {
    const sandbox = fixture();
    const agent = new agentMod.MiniCodingAgent({
      sandbox,
      provider: provider(CORRECT_REPLY),
    });
    expect((await agent.runTests()).exitCode).toBe(1);

    const result = await agent.solveBug("src/math.mjs");
    expect(result.success).toBe(true);
    expect(result.testsPassed).toBe(true);
    expect(agent.readFile("src/math.mjs")).toContain("return a + b");
    expect((await agent.runTests()).exitCode).toBe(0);
    // The buggy source reached the model; the fix did not.
    expect(result.modelInput).toContain("a - b");
    expect(result.modelInput).not.toContain("return a + b");

    // A patch whose text contains the answer but whose behaviour is wrong fails.
    const textOnlySandbox = fixture();
    const textOnly = new agentMod.MiniCodingAgent({
      sandbox: textOnlySandbox,
      provider: provider(TEXT_ONLY_REPLY),
    });
    const textResult = await textOnly.solveBug("src/math.mjs");
    expect(textResult.success).toBe(false);
    expect(textResult.testOutput).toContain("fail 1");

    // A differently written, behaviourally correct patch passes.
    const differentSandbox = fixture();
    const different = new agentMod.MiniCodingAgent({
      sandbox: differentSandbox,
      provider: provider(DIFFERENT_REPLY),
    });
    expect((await different.solveBug("src/math.mjs")).success).toBe(true);
    expect((await different.runTests()).exitCode).toBe(0);
  });

  it("test_enforces_package_allowlist_rejects_unapproved", async () => {
    const agent = new agentMod.MiniCodingAgent({
      sandbox: fixture(),
      provider: provider(CORRECT_REPLY),
      allowedPackages: ["vitest", "zod"],
    });
    await expect(
      agent.installPackage("malicious-crypto-miner"),
    ).rejects.toThrow(/violates dependency allowlist/);

    // An empty allowlist forbids every package. It does not mean "use the defaults".
    const closed = new agentMod.MiniCodingAgent({
      sandbox: fixture(),
      provider: provider(CORRECT_REPLY),
      allowedPackages: [],
    });
    await expect(closed.installPackage("zod")).rejects.toThrow(
      /violates dependency allowlist/,
    );
  });

  it("test_requires_human_approval_for_risky_actions", async () => {
    let prompted = false;
    let approved = false;
    const agent = new agentMod.MiniCodingAgent({
      sandbox: fixture(),
      provider: provider(CORRECT_REPLY),
      onApproval: async (req) => {
        prompted = true;
        expect(req.risk).toBe("HIGH");
        return approved;
      },
    });
    approved = false;
    expect(await agent.pushRemote()).toBe(false);
    expect(prompted).toBe(true);

    prompted = false;
    approved = true;
    expect(await agent.deleteFile("src/math.mjs")).toBe(true);
    expect(prompted).toBe(true);
    expect(agent.readRepo()).not.toContain("src/math.mjs");
  });
});
