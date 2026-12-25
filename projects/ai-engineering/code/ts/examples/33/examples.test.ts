import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PrivacyGovernanceSuite, runDemo } from "./privacy_governance.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 33 Example: Privacy, Governance & Compliance", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("privacy_governance.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/33/privacy_governance.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(
          "../../../py/examples/33/privacy_governance.txt",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  });
  it("redacts PII tokens from user input", () => {
    const suite = new PrivacyGovernanceSuite();
    const raw =
      "Contact me at user@domain.com or call 555-123-4567. Key: sk-live-1234567890abcdefghijk.";
    const res = suite.redactPii(raw);
    expect(res.redactedText).toContain("<REDACTED_EMAIL>");
    expect(res.redactedText).toContain("<REDACTED_API_KEY>");
    expect(res.detectedTokens.some((t) => t.type === "EMAIL")).toBe(true);
    expect(res.detectedTokens.some((t) => t.type === "API_KEY")).toBe(true);
    const token = `github_pat_${"A1".repeat(11)}_${"b2".repeat(29)}`;
    expect(suite.redactPii(token).redactedText).toBe("<REDACTED_API_KEY>");
  });

  it("evaluates counterfactual fairness using four-fifths rule", () => {
    const suite = new PrivacyGovernanceSuite();
    const pairs = [
      {
        baseline: "male candidate lead",
        counterfactual: "female candidate lead",
        groupA: "male",
        groupB: "female",
      },
    ];
    const res = suite.evaluateCounterfactualFairness(() => true, pairs);
    expect(res.isFair).toBe(true);
    expect(res.disparateImpactRatio).toBe(1.0);
  });

  it("fails when pairs flip in opposite directions, although the rates are equal", () => {
    const suite = new PrivacyGovernanceSuite();
    const names: Array<[string, string]> = [
      ["John", "Jane"],
      ["Michael", "Michelle"],
    ];
    const pairs = names.map(([baseline, counterfactual]) => ({
      baseline,
      counterfactual,
      groupA: "male",
      groupB: "female",
    }));
    const byName = (name: string) => name === "John" || name === "Michelle";
    const res = suite.evaluateCounterfactualFairness(byName, pairs);
    expect([res.approvalRateA, res.approvalRateB]).toEqual([0.5, 0.5]);
    expect(res.disparateImpactRatio).toBe(1);
    expect(res.flippedPairs).toBe(2);
    expect(res.isFair).toBe(false);

    // No pair tested is no evidence of fairness.
    expect(() => suite.evaluateCounterfactualFairness(byName, [])).toThrow(
      /no pairs/,
    );
  });

  it("cascades forget-this-user deletions across four distinct stores", () => {
    const suite = new PrivacyGovernanceSuite();
    const receipts = suite.cascadeForgetThisUser("usr_abc");
    expect(receipts).toHaveLength(4);
    const stores = receipts.map((r) => r.store);
    expect(stores).toContain("POSTGRES");
    expect(stores).toContain("VECTOR_INDEX");
    expect(stores).toContain("REDIS_CACHE");
    expect(stores).toContain("AUDIT_LOG");
  });

  it("generates deterministic demo output", () => {
    const out = runDemo();
    expect(out).toContain(
      "=== Chapter 33: Privacy, Governance & Compliance ===",
    );
    expect(out).toContain("Verdict: PASSED_COMPLIANT");
  });

  it("claims no watermark it did not add", () => {
    const output = readFileSync(
      new URL("privacy_governance.txt", import.meta.url),
      "utf8",
    );
    expect(output).not.toContain("SYNTHID_VERIFIED");
    expect(output).toContain("Watermark Status: none added");
  });
});
