"""Review Focus 3: a fork's CI, or any copy without the AGENT_REVIEW_KEY secret,
must skip the agent review as success and never call a model provider."""

import importlib.util
import json
import re
from pathlib import Path
from typing import Any, cast

import pytest

_spec = importlib.util.spec_from_file_location(
    "chapter03_workflow", Path(__file__).parents[1] / "workflow.py"
)
assert _spec and _spec.loader
_workflow = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_workflow)
parse_workflow = _workflow.parse_workflow

WORKFLOW = Path(__file__).parents[5] / ".github" / "workflows" / "agent-review.yml"
GATE = "needs.key-check.outputs.present == 'true'"
PROVIDER = re.compile(
    r"anthropic|claude|openai|codex|gemini|antigravity|\bagy\b|opencode|cursor|ollama",
    re.IGNORECASE,
)

type Map = dict[str, Any]


def _map(value: object, what: str) -> Map:
    if not isinstance(value, dict):
        raise TypeError(f"{what} is not a mapping")
    return cast(Map, value)


def _steps(job: Map) -> list[Map]:
    steps = job.get("steps")
    items = cast(list[object], steps) if isinstance(steps, list) else []
    return [cast(Map, s) for s in items if isinstance(s, dict)]


def _needs(job: Map) -> list[str]:
    needs = job.get("needs")
    if isinstance(needs, list):
        return [n for n in cast(list[object], needs) if isinstance(n, str)]
    return [needs] if isinstance(needs, str) else []


def problems(source: str) -> list[str]:
    """Every reason the workflow could spend money or fail without the secret."""
    found: list[str] = []
    doc = _map(parse_workflow(source), "workflow")
    if "pull_request_target" in _map(doc.get("on"), "on"):
        found.append("pull_request_target hands secrets to fork code")
    jobs = _map(doc.get("jobs"), "jobs")

    check = _map(jobs.get("key-check"), "jobs.key-check")
    if PROVIDER.search(json.dumps(check)):
        found.append("key-check mentions a provider")
    out = _map(check.get("outputs"), "key-check outputs").get("present")
    match = re.search(r"steps\.([\w-]+)\.outputs\.present", str(out))
    probe = next((s for s in _steps(check) if match and s.get("id") == match[1]), None)
    env = _map(probe.get("env") or {}, "probe env") if probe else {}
    variable = next(
        (k for k, v in env.items() if v == "${{ secrets.AGENT_REVIEW_KEY }}"), None
    )
    run = str(probe.get("run", "")) if probe else ""
    if (
        not variable
        or f'-n "${variable}"' not in run
        or 'echo "present=true"' not in run
        or 'echo "present=false"' not in run
    ):
        found.append("key-check does not report whether the secret is non-empty")

    for name, value in jobs.items():
        if name == "key-check":
            continue
        job = _map(value, f"jobs.{name}")
        text = json.dumps(job)
        spends = bool(PROVIDER.search(text)) or "secrets." in text
        if spends and (job.get("if") != GATE or "key-check" not in _needs(job)):
            found.append(f"{name} can run a provider without the secret")

    semgrep = _map(jobs.get("semgrep"), "jobs.semgrep")
    if "if" in semgrep or _needs(semgrep) or "secrets." in json.dumps(semgrep):
        found.append("the Semgrep gate depends on the secret or another job")
    if not any(
        re.search(r"\bsemgrep\b.*\bscan\b.*--error", str(s.get("run")))
        for s in _steps(semgrep)
    ):
        found.append("the Semgrep gate does not fail on findings")

    review = _map(jobs.get("review"), "jobs.review")
    review_run = "\n".join(str(s.get("run", "")) for s in _steps(review))
    if not review.get("timeout-minutes"):
        found.append("review has no timeout")
    if "--max-budget-usd" not in review_run or "--max-turns" not in review_run:
        found.append("review has no budget or turn cap")
    return found


SOURCE = WORKFLOW.read_text(encoding="utf-8")


def test_ci_review_skips_without_secret() -> None:
    assert problems(SOURCE) == []
    jobs = _map(_map(parse_workflow(SOURCE), "doc").get("jobs"), "jobs")
    assert _map(jobs.get("review"), "review").get("if") == GATE


def test_ci_review_check_notices_unsafe_variants() -> None:
    assert "review can run a provider without the secret" in problems(
        SOURCE.replace(f"    if: {GATE}\n", "")
    )
    assert "the Semgrep gate depends on the secret or another job" in problems(
        SOURCE.replace(
            "    name: Static analysis gate (Semgrep)\n",
            "    name: Static analysis gate (Semgrep)\n    needs: key-check\n",
        )
    )
    assert "review has no budget or turn cap" in problems(
        SOURCE.replace("--max-budget-usd", "--budget")
    )
    assert "pull_request_target hands secrets to fork code" in problems(
        SOURCE.replace("pull_request:", "pull_request_target:", 1)
    )


def test_small_yaml_reader() -> None:
    assert parse_workflow(
        "a:\n  - x: '1'\n    y: \"two # not a comment\"\n  - plain # comment\n"
        "b: |\n  line 1\n  # kept\n"
    ) == {"a": [{"x": "1", "y": "two # not a comment"}, "plain"], "b": "line 1\n# kept\n"}
    with pytest.raises(ValueError, match="unsupported"):
        parse_workflow("a: [1, 2]\n")
