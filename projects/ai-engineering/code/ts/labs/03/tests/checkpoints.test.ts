import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { repoFromDir, repoFromFiles } from "../repo.ts";
import type * as Solution from "../solution/index.ts";

const { scoreReadiness } = await load<typeof Solution>("index");
const before = repoFromDir(
  new URL("../fixture/before", import.meta.url).pathname,
);
const target = process.env.BOOK_TARGET ?? "";

const item = (files: Record<string, string>, id: string) =>
  scoreReadiness(repoFromFiles(files)).items.find((i) => i.id === id);
const passes = (files: Record<string, string>, id: string) =>
  item(files, id)?.passed;

const SKILL = (
  name: string,
  description = "Runs the checks. Use before finishing.",
) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# Steps\n`;

describe("checkpoint 1: the instruction files", () => {
  it("lists nine items whose weights total 100, each with advice", () => {
    const { items, score } = scoreReadiness(repoFromFiles({}));
    expect(items.map((i) => i.id)).toEqual([
      "agents-md",
      "claude-md-imports-agents",
      "test-command",
      "lint-command",
      "typecheck-command",
      "reproducible-env",
      "agent-skill",
      "agent-hook",
      "ci-static-analysis",
    ]);
    expect(items.reduce((sum, i) => sum + i.weight, 0)).toBe(100);
    expect(items.every((i) => i.advice.trim().length > 0)).toBe(true);
    expect(score).toBe(0);
  });
  it("needs a nonblank AGENTS.md at the root", () => {
    expect(passes({ "AGENTS.md": "# Rules\n" }, "agents-md")).toBe(true);
    expect(passes({ "AGENTS.md": " \n" }, "agents-md")).toBe(false);
    expect(passes({ "docs/AGENTS.md": "# Rules\n" }, "agents-md")).toBe(false);
  });
  it("accepts no CLAUDE.md, or a CLAUDE.md that imports @AGENTS.md", () => {
    const agents = { "AGENTS.md": "# Rules\n" };
    const id = "claude-md-imports-agents";
    expect(passes(agents, id)).toBe(true);
    expect(passes({ ...agents, "CLAUDE.md": "See @AGENTS.md\n" }, id)).toBe(
      true,
    );
    expect(passes({ ...agents, "CLAUDE.md": "@AGENTS.md\n" }, id)).toBe(true);
    expect(passes({ ...agents, "CLAUDE.md": "Use pnpm.\n" }, id)).toBe(false);
    expect(passes({ ...agents, "CLAUDE.md": "`@AGENTS.md`\n" }, id)).toBe(
      false,
    );
    expect(passes({ "CLAUDE.md": "@AGENTS.md\n" }, id)).toBe(false);
  });
});

describe("checkpoint 2: commands the agent can run", () => {
  it("finds test, lint and type-check commands in AGENTS.md code", () => {
    const files = {
      "AGENTS.md":
        "Run `pnpm test`.\n\n```\nuv run ruff check .\nuv run pyright\n```\n",
    };
    expect(passes(files, "test-command")).toBe(true);
    expect(passes(files, "lint-command")).toBe(true);
    expect(passes(files, "typecheck-command")).toBe(true);
  });
  it("ignores prose that only talks about testing", () => {
    const files = { "AGENTS.md": "Please test and lint and typecheck.\n" };
    expect(passes(files, "test-command")).toBe(false);
    expect(passes(files, "lint-command")).toBe(false);
    expect(passes(files, "typecheck-command")).toBe(false);
  });
});

describe("checkpoint 3: environment, skill, hook and CI gate", () => {
  it("accepts a devcontainer or a root lockfile", () => {
    expect(
      passes({ ".devcontainer/devcontainer.json": "{}" }, "reproducible-env"),
    ).toBe(true);
    expect(passes({ "uv.lock": "" }, "reproducible-env")).toBe(true);
    expect(passes({ "pnpm-lock.yaml": "" }, "reproducible-env")).toBe(true);
    expect(passes({ "vendor/uv.lock": "" }, "reproducible-env")).toBe(false);
  });
  it("accepts an Agent Skills SKILL.md for Claude Code, OpenCode or .agents", () => {
    for (const dir of [".claude", ".agents", ".opencode"])
      expect(
        passes(
          { [`${dir}/skills/run-checks/SKILL.md`]: SKILL("run-checks") },
          "agent-skill",
        ),
      ).toBe(true);
  });
  it("rejects a skill whose name breaks the format or misses its folder", () => {
    const at = ".claude/skills/run-checks/SKILL.md";
    expect(passes({ [at]: SKILL("other-name") }, "agent-skill")).toBe(false);
    expect(passes({ [at]: SKILL("Run-Checks") }, "agent-skill")).toBe(false);
    expect(passes({ [at]: SKILL("run-checks", "") }, "agent-skill")).toBe(
      false,
    );
    expect(passes({ [at]: "# no frontmatter\n" }, "agent-skill")).toBe(false);
    expect(
      passes(
        { ".claude/skills/run--checks/SKILL.md": SKILL("run--checks") },
        "agent-skill",
      ),
    ).toBe(false);
  });
  it("accepts a hook for Claude Code, Codex, Cursor or OpenCode", () => {
    const hooks = JSON.stringify({ hooks: { PostToolUse: [] } });
    expect(passes({ ".claude/settings.json": hooks }, "agent-hook")).toBe(true);
    expect(passes({ ".codex/hooks.json": hooks }, "agent-hook")).toBe(true);
    expect(
      passes(
        { ".cursor/hooks.json": '{"version":1,"hooks":{"afterFileEdit":[]}}' },
        "agent-hook",
      ),
    ).toBe(true);
    expect(
      passes({ ".opencode/plugins/lint.ts": "export {}\n" }, "agent-hook"),
    ).toBe(true);
    expect(
      passes({ ".claude/settings.json": '{"hooks":{}}' }, "agent-hook"),
    ).toBe(false);
    expect(passes({ ".claude/settings.json": "not json" }, "agent-hook")).toBe(
      false,
    );
  });
  it("finds a Semgrep or CodeQL step in a workflow", () => {
    const id = "ci-static-analysis";
    expect(
      passes({ ".github/workflows/a.yml": "- run: semgrep scan\n" }, id),
    ).toBe(true);
    expect(
      passes(
        { ".github/workflows/b.yaml": "uses: github/codeql-action/init@v4\n" },
        id,
      ),
    ).toBe(true);
    expect(
      passes({ ".github/workflows/c.yml": "- run: pnpm test\n" }, id),
    ).toBe(false);
    expect(passes({ "docs/semgrep.yml": "semgrep\n" }, id)).toBe(false);
  });
  it("rounds the weighted share of passed items to a 0-100 score", () => {
    expect(scoreReadiness(repoFromFiles({ "uv.lock": "" })).score).toBe(10);
  });
});

describe("checkpoint 4: your agent files", () => {
  it("test_readiness_before_after: your repo scores higher than the fixture", () => {
    const mine = scoreReadiness(repoFromDir(`${target}/repo`));
    const old = scoreReadiness(before);
    expect(old.score).toBe(10);
    expect(mine.score).toBeGreaterThan(old.score);
    const passed = new Set(mine.items.filter((i) => i.passed).map((i) => i.id));
    for (const id of [
      "agents-md",
      "claude-md-imports-agents",
      "test-command",
      "agent-skill",
      "agent-hook",
    ])
      expect(passed, id).toContain(id);
  });
});
