from collections.abc import Callable
from typing import Literal, Protocol, TypedDict


class Check(TypedDict):
    name: str
    status: Literal["ok", "missing", "optional-missing", "error"]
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
    @property
    def port_open(self) -> Callable[[str, int], bool]: ...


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


def exit_code(checks: list[Check]) -> int:
    """1 if any check is "missing" or "error", else 0. Already done: do not change it."""
    return 1 if any(c["status"] in ("missing", "error") for c in checks) else 0


def run_doctor(env: Env) -> list[Check]:
    """The doctor so far checks node and git. YOUR TASK: add a check named `postgres`
    that asks `env.port_open("localhost", 5432)`.

    Contract (the tests check exactly this):
    - port open: status "ok", empty nextStep, any non-empty detail.
    - port closed, or `env.port_open` raises: status "error", nextStep "make up", and a
      detail that is exactly the text
      `Postgres is not reachable on localhost:5432 — run make up`
      (an em dash, not a hyphen).
    - the node and git checks keep working, and the result still has exactly one
      check per name. Because exit_code() fails on "error", a closed port exits 1.
    """
    return [version_check(env, "node"), version_check(env, "git")]
