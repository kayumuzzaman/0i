import json  # noqa: F401  # pyright: ignore[reportUnusedImport]  (for has_hook)
import re
from collections.abc import Sequence
from typing import Protocol, TypedDict


class RepoView(Protocol):
    """File paths (POSIX, relative, sorted) and a reader that returns None when absent."""

    @property
    def files(self) -> Sequence[str]: ...

    def read(self, path: str) -> str | None: ...


class ReadinessItem(TypedDict):
    id: str
    passed: bool
    weight: int
    advice: str


class Readiness(TypedDict):
    score: int
    items: list[ReadinessItem]


# region weights
# Each check, its weight (the weights total 100) and what to do if it fails.
CHECKS: list[tuple[str, int, str]] = [
    ("agents-md", 20, "Add a root AGENTS.md: the commands and rules every agent should follow."),
    ("claude-md-imports-agents", 5, "Delete CLAUDE.md or make it import @AGENTS.md, so Claude Code reads the same rules."),
    ("test-command", 15, "Put the fast test command in AGENTS.md as code, for example `pnpm test`."),
    ("lint-command", 10, "Put the lint command in AGENTS.md as code, for example `pnpm lint`."),
    ("typecheck-command", 10, "Put the type-check command in AGENTS.md as code, for example `pnpm typecheck`."),
    ("reproducible-env", 10, "Commit a lockfile or a .devcontainer so every run installs the same versions."),
    ("agent-skill", 10, "Add a skill in Agent Skills format: <dir>/skills/<name>/SKILL.md with name and description."),
    ("agent-hook", 10, "Add a hook that runs a check automatically, for your agent's hook file."),
    ("ci-static-analysis", 10, "Add a Semgrep or CodeQL step to a workflow in .github/workflows/."),
]
# endregion weights

LOCKFILES = {
    "pnpm-lock.yaml",
    "package-lock.json",
    "yarn.lock",
    "bun.lock",
    "uv.lock",
    "poetry.lock",
    "Cargo.lock",
    "go.sum",
}
SKILL_PATH = re.compile(r"^(?:\.claude|\.agents|\.opencode)/skills/([^/]+)/SKILL\.md$")
SKILL_NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
HOOK_FILES = (".claude/settings.json", ".codex/hooks.json", ".cursor/hooks.json")
_FENCE = re.compile(r"^```[^\n]*\n(.*?)^```", re.MULTILINE | re.DOTALL)


def code_text(markdown: str) -> list[str]:
    """Text inside inline code spans and fenced code blocks: where commands live."""
    out: list[str] = []

    def keep(match: re.Match[str]) -> str:
        out.extend(line for line in match[1].split("\n") if line.strip())
        return ""

    outside = _FENCE.sub(keep, markdown)
    out.extend(re.findall(r"`([^`\n]+)`", outside))
    return out


def frontmatter(text: str) -> dict[str, str] | None:
    """The `key: value` lines of a leading `---` frontmatter block, or None."""
    match = re.match(r"^---\r?\n(.*?)\r?\n---(?:\r?\n|$)", text, re.DOTALL)
    if not match:
        return None
    fields: dict[str, str] = {}
    for line in re.split(r"\r?\n", match[1]):
        kv = re.match(r"^([A-Za-z][\w-]*):\s*(.*)$", line)
        if kv:
            fields[kv[1]] = re.sub(r"^([\"'])(.*)\1$", r"\2", kv[2].strip())
    return fields


# region checks
# YOUR WORK. Replace each raise with the rule from the chapter's lab section.
# The checkpoint tests in labs/03/tests/test_readiness.py pin every rule.


def has_agents_md(repo: RepoView) -> bool:
    """Checkpoint 1: True when the root AGENTS.md exists and is not blank."""
    raise NotImplementedError("TODO checkpoint 1: has_agents_md")


def claude_md_imports_agents(repo: RepoView) -> bool:
    """Checkpoint 1: True when AGENTS.md passes and either there is no root CLAUDE.md
    or CLAUDE.md imports it with @AGENTS.md outside any code span or fence."""
    raise NotImplementedError("TODO checkpoint 1: claude_md_imports_agents")


def documents(repo: RepoView, words: re.Pattern[str]) -> bool:
    """Checkpoint 2: True when a line of AGENTS.md code (see code_text) matches `words`."""
    raise NotImplementedError("TODO checkpoint 2: documents")


def has_skill(repo: RepoView) -> bool:
    """Checkpoint 3: True for a .claude, .agents or .opencode skills/<folder>/SKILL.md
    whose frontmatter name equals the folder, follows the Agent Skills name rule
    (SKILL_NAME, at most 64 characters) and has a 1-1024 character description."""
    raise NotImplementedError("TODO checkpoint 3: has_skill")


def has_hook(repo: RepoView) -> bool:
    """Checkpoint 3: True for a .opencode/plugins/*.ts or *.js file, or a HOOK_FILES
    file that parses as JSON with a non-empty "hooks" object."""
    raise NotImplementedError("TODO checkpoint 3: has_hook")
# endregion checks


def score_readiness(repo: RepoView) -> Readiness:
    """Score how ready a repository is for coding agents, from 0 to 100."""
    files = list(repo.files)
    results = {
        "agents-md": has_agents_md(repo),
        "claude-md-imports-agents": claude_md_imports_agents(repo),
        "test-command": documents(repo, re.compile(r"test", re.IGNORECASE)),
        "lint-command": documents(repo, re.compile(r"lint|ruff|biome|eslint", re.IGNORECASE)),
        "typecheck-command": documents(repo, re.compile(r"typecheck|\btsc\b|pyright|mypy", re.IGNORECASE)),
        "reproducible-env": any(p in LOCKFILES for p in files)
        or ".devcontainer/devcontainer.json" in files
        or ".devcontainer.json" in files,
        "agent-skill": has_skill(repo),
        "agent-hook": has_hook(repo),
        "ci-static-analysis": any(
            re.match(r"^\.github/workflows/[^/]+\.ya?ml$", p)
            and re.search(r"semgrep|github/codeql-action", repo.read(p) or "", re.IGNORECASE)
            for p in files
        ),
    }
    items: list[ReadinessItem] = [
        {"id": i, "passed": results[i], "weight": w, "advice": a} for i, w, a in CHECKS
    ]
    total = sum(i["weight"] for i in items)
    earned = sum(i["weight"] for i in items if i["passed"])
    # Round half up, as JavaScript's Math.round does for these nonnegative scores.
    return {"score": (200 * earned + total) // (2 * total) if total else 0, "items": items}
