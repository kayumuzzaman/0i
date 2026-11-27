import type { RepoView } from "../repo.ts";

export type ReadinessItem = {
  id: string;
  passed: boolean;
  weight: number;
  advice: string;
};
export type Readiness = { score: number; items: ReadinessItem[] };

// #region weights
/** Each check, its weight (the weights total 100) and what to do if it fails. */
export const CHECKS = [
  [
    "agents-md",
    20,
    "Add a root AGENTS.md: the commands and rules every agent should follow.",
  ],
  [
    "claude-md-imports-agents",
    5,
    "Delete CLAUDE.md or make it import @AGENTS.md, so Claude Code reads the same rules.",
  ],
  [
    "test-command",
    15,
    "Put the fast test command in AGENTS.md as code, for example `pnpm test`.",
  ],
  [
    "lint-command",
    10,
    "Put the lint command in AGENTS.md as code, for example `pnpm lint`.",
  ],
  [
    "typecheck-command",
    10,
    "Put the type-check command in AGENTS.md as code, for example `pnpm typecheck`.",
  ],
  [
    "reproducible-env",
    10,
    "Commit a lockfile or a .devcontainer so every run installs the same versions.",
  ],
  [
    "agent-skill",
    10,
    "Add a skill in Agent Skills format: <dir>/skills/<name>/SKILL.md with name and description.",
  ],
  [
    "agent-hook",
    10,
    "Add a hook that runs a check automatically, for your agent's hook file.",
  ],
  [
    "ci-static-analysis",
    10,
    "Add a Semgrep or CodeQL step to a workflow in .github/workflows/.",
  ],
] as const;
// #endregion weights

export const LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "uv.lock",
  "poetry.lock",
  "Cargo.lock",
  "go.sum",
]);
export const SKILL_PATH =
  /^(?:\.claude|\.agents|\.opencode)\/skills\/([^/]+)\/SKILL\.md$/;
export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HOOK_FILES = [
  ".claude/settings.json",
  ".codex/hooks.json",
  ".cursor/hooks.json",
];

/** Text inside inline code spans and fenced code blocks: where commands live. */
export function codeText(markdown: string): string[] {
  const out: string[] = [];
  const outside = markdown.replace(
    /^```[^\n]*\n([\s\S]*?)^```/gm,
    (_, body: string) => {
      out.push(...body.split("\n").filter((l) => l.trim()));
      return "";
    },
  );
  for (const m of outside.matchAll(/`([^`\n]+)`/g)) if (m[1]) out.push(m[1]);
  return out;
}

/** The `key: value` lines of a leading `---` frontmatter block, or undefined. */
export function frontmatter(text: string): Record<string, string> | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m?.[1]) return undefined;
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv?.[1])
      fields[kv[1]] = (kv[2] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return fields;
}

// #region checks
function hasAgentsMd(repo: RepoView): boolean {
  return (repo.read("AGENTS.md") ?? "").trim() !== "";
}

function claudeMdImportsAgents(repo: RepoView): boolean {
  if (!hasAgentsMd(repo)) return false;
  const claude = repo.read("CLAUDE.md");
  if (claude === undefined) return true; // Claude Code then reads AGENTS.md itself
  const prose = claude
    .replace(/^```[\s\S]*?^```/gm, "")
    .replace(/`[^`\n]*`/g, "");
  return /(^|\s)@AGENTS\.md(?=\s|$)/m.test(prose);
}

function documents(repo: RepoView, words: RegExp): boolean {
  return codeText(repo.read("AGENTS.md") ?? "").some((line) =>
    words.test(line),
  );
}

function hasSkill(repo: RepoView): boolean {
  return repo.files.some((path) => {
    const folder = SKILL_PATH.exec(path)?.[1];
    if (!folder) return false;
    const meta = frontmatter(repo.read(path) ?? "");
    const description = meta?.description ?? "";
    return (
      meta?.name === folder &&
      folder.length <= 64 &&
      SKILL_NAME.test(folder) &&
      description.length > 0 &&
      description.length <= 1024
    );
  });
}

function hasHook(repo: RepoView): boolean {
  if (repo.files.some((p) => /^\.opencode\/plugins\/[^/]+\.(?:ts|js)$/.test(p)))
    return true;
  return HOOK_FILES.some((path) => {
    try {
      const hooks = JSON.parse(repo.read(path) ?? "null")?.hooks;
      return (
        typeof hooks === "object" &&
        hooks !== null &&
        !Array.isArray(hooks) &&
        Object.keys(hooks).length > 0
      );
    } catch {
      return false;
    }
  });
}
// #endregion checks

/** Score how ready a repository is for coding agents, from 0 to 100. */
export function scoreReadiness(repo: RepoView): Readiness {
  const results: Record<(typeof CHECKS)[number][0], boolean> = {
    "agents-md": hasAgentsMd(repo),
    "claude-md-imports-agents": claudeMdImportsAgents(repo),
    "test-command": documents(repo, /test/i),
    "lint-command": documents(repo, /lint|ruff|biome|eslint/i),
    "typecheck-command": documents(repo, /typecheck|\btsc\b|pyright|mypy/i),
    "reproducible-env":
      repo.files.some((p) => LOCKFILES.has(p)) ||
      repo.files.includes(".devcontainer/devcontainer.json") ||
      repo.files.includes(".devcontainer.json"),
    "agent-skill": hasSkill(repo),
    "agent-hook": hasHook(repo),
    "ci-static-analysis": repo.files.some(
      (p) =>
        /^\.github\/workflows\/[^/]+\.ya?ml$/.test(p) &&
        /semgrep|github\/codeql-action/i.test(repo.read(p) ?? ""),
    ),
  };
  const items = CHECKS.map(([id, weight, advice]) => ({
    id,
    passed: results[id],
    weight,
    advice,
  }));
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  const earned = items.reduce((sum, i) => sum + (i.passed ? i.weight : 0), 0);
  return { score: total ? Math.round((100 * earned) / total) : 0, items };
}
