import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWorkflow, type Yaml } from "../workflow.ts";

// Review Focus 3: a fork's CI, or any copy without the AGENT_REVIEW_KEY secret,
// must skip the agent review as success and never call a model provider.
const WORKFLOW = new URL(
  "../../../../../.github/workflows/agent-review.yml",
  import.meta.url,
);
const GATE = "needs.key-check.outputs.present == 'true'";
const PROVIDER =
  /anthropic|claude|openai|codex|gemini|antigravity|\bagy\b|opencode|cursor|ollama/i;

type Map = { [key: string]: Yaml };
const isMap = (v: Yaml | undefined): v is Map =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const asMap = (v: Yaml | undefined, what: string): Map => {
  if (!isMap(v)) throw new Error(`${what} is not a mapping`);
  return v;
};
const steps = (job: Map): Map[] =>
  (Array.isArray(job.steps) ? job.steps : []).filter(isMap);
const needs = (job: Map): string[] =>
  Array.isArray(job.needs)
    ? job.needs.filter((n): n is string => typeof n === "string")
    : typeof job.needs === "string"
      ? [job.needs]
      : [];

/** Every reason the workflow could spend money or fail without the secret. */
function problems(source: string): string[] {
  const found: string[] = [];
  const doc = asMap(parseWorkflow(source), "workflow");
  const on = asMap(doc.on, "on");
  if ("pull_request_target" in on)
    found.push("pull_request_target hands secrets to fork code");
  const jobs = asMap(doc.jobs, "jobs");

  const check = asMap(jobs["key-check"], "jobs.key-check");
  if (PROVIDER.test(JSON.stringify(check)))
    found.push("key-check mentions a provider");
  const out = asMap(check.outputs, "key-check outputs").present;
  const id = /steps\.([\w-]+)\.outputs\.present/.exec(String(out))?.[1];
  const probe = steps(check).find((s) => s.id === id);
  const env = probe ? asMap(probe.env ?? {}, "probe env") : {};
  const variable = Object.keys(env).find(
    (k) => env[k] === `$\{{ secrets.AGENT_REVIEW_KEY }}`,
  );
  const run = String(probe?.run ?? "");
  if (
    !variable ||
    !run.includes(`-n "$${variable}"`) ||
    !run.includes('echo "present=true"') ||
    !run.includes('echo "present=false"')
  )
    found.push("key-check does not report whether the secret is non-empty");

  for (const [name, value] of Object.entries(jobs)) {
    if (name === "key-check") continue;
    const job = asMap(value, `jobs.${name}`);
    const text = JSON.stringify(job);
    const spends = PROVIDER.test(text) || text.includes("secrets.");
    if (spends && (job.if !== GATE || !needs(job).includes("key-check")))
      found.push(`${name} can run a provider without the secret`);
  }

  const semgrep = asMap(jobs.semgrep, "jobs.semgrep");
  const semgrepText = JSON.stringify(semgrep);
  if (
    "if" in semgrep ||
    needs(semgrep).length ||
    semgrepText.includes("secrets.")
  )
    found.push("the Semgrep gate depends on the secret or another job");
  if (
    !steps(semgrep).some((s) =>
      /\bsemgrep\b.*\bscan\b.*--error/.test(String(s.run)),
    )
  )
    found.push("the Semgrep gate does not fail on findings");

  const review = asMap(jobs.review, "jobs.review");
  const reviewRun = steps(review)
    .map((s) => String(s.run ?? ""))
    .join("\n");
  if (!review["timeout-minutes"]) found.push("review has no timeout");
  if (
    !reviewRun.includes("--max-budget-usd") ||
    !reviewRun.includes("--max-turns")
  )
    found.push("review has no budget or turn cap");
  return found;
}

const source = readFileSync(WORKFLOW, "utf8");

describe("test_ci_review_skips_without_secret", () => {
  it("passes every check on the real workflow", () => {
    expect(problems(source)).toEqual([]);
  });

  it("gates the review job on the key-check output", () => {
    const jobs = asMap(asMap(parseWorkflow(source), "doc").jobs, "jobs");
    expect(asMap(jobs.review, "review").if).toBe(GATE);
  });

  it("notices an ungated review, a gated Semgrep job and a missing cap", () => {
    expect(problems(source.replace(`    if: ${GATE}\n`, ""))).toContain(
      "review can run a provider without the secret",
    );
    expect(
      problems(
        source.replace(
          "    name: Static analysis gate (Semgrep)\n",
          "    name: Static analysis gate (Semgrep)\n    needs: key-check\n",
        ),
      ),
    ).toContain("the Semgrep gate depends on the secret or another job");
    expect(
      problems(source.replaceAll("--max-budget-usd", "--budget")),
    ).toContain("review has no budget or turn cap");
    expect(
      problems(source.replace("pull_request:", "pull_request_target:")),
    ).toContain("pull_request_target hands secrets to fork code");
  });
});

describe("the small YAML reader", () => {
  it("reads lists, literal blocks and quoted scalars, and refuses flow syntax", () => {
    expect(
      parseWorkflow(
        "a:\n  - x: '1'\n    y: \"two # not a comment\"\n  - plain # comment\nb: |\n  line 1\n  # kept\n",
      ),
    ).toEqual({
      a: [{ x: "1", y: "two # not a comment" }, "plain"],
      b: "line 1\n# kept\n",
    });
    expect(() => parseWorkflow("a: [1, 2]\n")).toThrow(/unsupported/);
  });
});
