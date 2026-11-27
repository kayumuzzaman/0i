import importlib.util
import json
import os
from pathlib import Path

from bookrun.target import load

score_readiness = load("index").score_readiness

_spec = importlib.util.spec_from_file_location(
    "chapter03_repo", Path(__file__).parents[1] / "repo.py"
)
assert _spec and _spec.loader
_repo = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_repo)
repo_from_dir, repo_from_files = _repo.repo_from_dir, _repo.repo_from_files

BEFORE = Path(__file__).parents[1] / "fixture" / "before"


def passes(files: dict[str, str], item_id: str) -> bool:
    items = score_readiness(repo_from_files(files))["items"]
    return next(i for i in items if i["id"] == item_id)["passed"]


def skill(name: str, description: str = "Runs the checks. Use before finishing.") -> str:
    return f"---\nname: {name}\ndescription: {description}\n---\n\n# Steps\n"


# checkpoint 1: the instruction files


def test_nine_items_total_100_with_advice() -> None:
    result = score_readiness(repo_from_files({}))
    assert [i["id"] for i in result["items"]] == [
        "agents-md",
        "claude-md-imports-agents",
        "test-command",
        "lint-command",
        "typecheck-command",
        "reproducible-env",
        "agent-skill",
        "agent-hook",
        "ci-static-analysis",
    ]
    assert sum(i["weight"] for i in result["items"]) == 100
    assert all(i["advice"].strip() for i in result["items"])
    assert result["score"] == 0


def test_agents_md_must_be_nonblank_at_root() -> None:
    assert passes({"AGENTS.md": "# Rules\n"}, "agents-md")
    assert not passes({"AGENTS.md": " \n"}, "agents-md")
    assert not passes({"docs/AGENTS.md": "# Rules\n"}, "agents-md")


def test_claude_md_absent_or_importing_agents() -> None:
    agents = {"AGENTS.md": "# Rules\n"}
    item = "claude-md-imports-agents"
    assert passes(agents, item)
    assert passes({**agents, "CLAUDE.md": "See @AGENTS.md\n"}, item)
    assert passes({**agents, "CLAUDE.md": "@AGENTS.md\n"}, item)
    assert not passes({**agents, "CLAUDE.md": "Use pnpm.\n"}, item)
    assert not passes({**agents, "CLAUDE.md": "`@AGENTS.md`\n"}, item)
    assert not passes({"CLAUDE.md": "@AGENTS.md\n"}, item)


# checkpoint 2: commands the agent can run


def test_commands_found_in_agents_md_code() -> None:
    files = {
        "AGENTS.md": "Run `pnpm test`.\n\n```\nuv run ruff check .\nuv run pyright\n```\n"
    }
    assert passes(files, "test-command")
    assert passes(files, "lint-command")
    assert passes(files, "typecheck-command")


def test_prose_about_testing_is_not_a_command() -> None:
    files = {"AGENTS.md": "Please test and lint and typecheck.\n"}
    assert not passes(files, "test-command")
    assert not passes(files, "lint-command")
    assert not passes(files, "typecheck-command")


# checkpoint 3: environment, skill, hook and CI gate


def test_devcontainer_or_root_lockfile() -> None:
    assert passes({".devcontainer/devcontainer.json": "{}"}, "reproducible-env")
    assert passes({"uv.lock": ""}, "reproducible-env")
    assert passes({"pnpm-lock.yaml": ""}, "reproducible-env")
    assert not passes({"vendor/uv.lock": ""}, "reproducible-env")


def test_agent_skills_for_each_agent_folder() -> None:
    for folder in (".claude", ".agents", ".opencode"):
        assert passes({f"{folder}/skills/run-checks/SKILL.md": skill("run-checks")}, "agent-skill")


def test_skill_name_rules() -> None:
    at = ".claude/skills/run-checks/SKILL.md"
    assert not passes({at: skill("other-name")}, "agent-skill")
    assert not passes({at: skill("Run-Checks")}, "agent-skill")
    assert not passes({at: skill("run-checks", "")}, "agent-skill")
    assert not passes({at: "# no frontmatter\n"}, "agent-skill")
    assert not passes(
        {".claude/skills/run--checks/SKILL.md": skill("run--checks")}, "agent-skill"
    )


def test_hooks_for_each_agent() -> None:
    hooks = json.dumps({"hooks": {"PostToolUse": []}})
    assert passes({".claude/settings.json": hooks}, "agent-hook")
    assert passes({".codex/hooks.json": hooks}, "agent-hook")
    assert passes(
        {".cursor/hooks.json": '{"version":1,"hooks":{"afterFileEdit":[]}}'}, "agent-hook"
    )
    assert passes({".opencode/plugins/lint.ts": "export {}\n"}, "agent-hook")
    assert not passes({".claude/settings.json": '{"hooks":{}}'}, "agent-hook")
    assert not passes({".claude/settings.json": "not json"}, "agent-hook")


def test_semgrep_or_codeql_in_a_workflow() -> None:
    item = "ci-static-analysis"
    assert passes({".github/workflows/a.yml": "- run: semgrep scan\n"}, item)
    assert passes({".github/workflows/b.yaml": "uses: github/codeql-action/init@v4\n"}, item)
    assert not passes({".github/workflows/c.yml": "- run: pnpm test\n"}, item)
    assert not passes({"docs/semgrep.yml": "semgrep\n"}, item)


def test_score_is_the_rounded_weighted_share() -> None:
    assert score_readiness(repo_from_files({"uv.lock": ""}))["score"] == 10


# checkpoint 4: your agent files


def test_readiness_before_after() -> None:
    mine = score_readiness(repo_from_dir(Path(os.environ["BOOK_TARGET"]) / "repo"))
    old = score_readiness(repo_from_dir(BEFORE))
    assert old["score"] == 10
    assert mine["score"] > old["score"]
    passed = {i["id"] for i in mine["items"] if i["passed"]}
    for item in ("agents-md", "claude-md-imports-agents", "test-command", "agent-skill", "agent-hook"):
        assert item in passed, item
