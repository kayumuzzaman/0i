from collections.abc import Callable
from typing import Any, Literal, Protocol, TypedDict

Status = Literal["ok", "missing", "optional-missing", "error"]


class Check(TypedDict):
    name: str
    status: Status
    detail: str
    nextStep: str


class RunResult(Protocol):
    @property
    def code(self) -> int: ...
    @property
    def stdout(self) -> str: ...


class Env(Protocol):
    @property
    def run(self) -> Callable[[str, list[str]], RunResult | None]: ...


class CliResult(TypedDict):
    code: int
    stdout: str


def version_check(env: Env, name: str) -> Check:
    result = env.run(name, ["--version"])
    if result is None or result.code != 0:
        return {
            "name": name,
            "status": "missing",
            "detail": f"{name} was not found",
            "nextStep": f"Install {name}.",
        }
    lines = result.stdout.strip().splitlines()
    return {
        "name": name,
        "status": "ok",
        "detail": lines[0] if lines else "",
        "nextStep": "",
    }


def run_doctor(env: Env) -> list[Check]:
    """Already done: node and git."""
    return [version_check(env, "node"), version_check(env, "git")]


def exit_code(checks: list[Check]) -> int:
    """Already done: 1 if any check is "missing" or "error", else 0."""
    return 1 if any(c["status"] in ("missing", "error") for c in checks) else 0


def render_text(checks: list[Check]) -> str:
    """Already done: the text report, one line per check."""
    return "".join(f"{c['status']} {c['name']}: {c['detail']}\n" for c in checks)


def validate_report(value: Any) -> dict[str, Any]:
    """YOUR TASK, part 1: check that `value` really is a report, and return it.

    A valid report is a dict with exactly the keys `schemaVersion` (the number 1),
    `ok` (a bool) and `checks` (a list). Each check is a dict with exactly the keys
    `name` (a non-blank str), `status` (one of "ok", "missing", "optional-missing",
    "error"), `detail` (a str) and `nextStep` (a str, which may be empty only when the
    status is "ok"). A bool is not the number 1.

    Contract (the tests check exactly this): otherwise raise ValueError whose message
    contains the path of the first problem: `report` when the value is not a dict,
    `schemaVersion`, `ok` or `checks` for a bad top-level field, `checks[1].status`
    (the index is the check's position) for a bad field inside a check, and the key
    itself (`extra`, `checks[0].extra`) for an unexpected key.
    """
    raise NotImplementedError("TODO: validate the report")


def doctor_cli(argv: list[str], env: Env) -> CliResult:
    """YOUR TASK, part 2: add a `--json` flag.

    With `--json` in `argv`, `stdout` is one JSON document, the report
    `{"schemaVersion": 1, "ok": ok, "checks": checks}` where `ok` is true exactly when
    the exit code is 0. Run the report through validate_report before returning it, so
    a bug can never print invalid JSON. Without `--json`, `stdout` is
    render_text(checks). The exit code is exit_code(checks) either way. Other tokens
    in `argv` are ignored.
    """
    checks = run_doctor(env)
    return {"code": exit_code(checks), "stdout": render_text(checks)}
