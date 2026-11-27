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
    """1 if any check is "missing" or "error", else 0."""
    return 1 if any(c["status"] in ("missing", "error") for c in checks) else 0


def postgres_check(env: Env) -> Check:
    try:
        open_ = env.port_open("localhost", 5432)
    except Exception:  # noqa: BLE001 - a probe must never crash the doctor
        open_ = False
    if open_:
        return {
            "name": "postgres",
            "status": "ok",
            "detail": "Postgres is accepting connections on localhost:5432",
            "nextStep": "",
        }
    return {
        "name": "postgres",
        "status": "error",
        "detail": "Postgres is not reachable on localhost:5432 — run make up",
        "nextStep": "make up",
    }


def run_doctor(env: Env) -> list[Check]:
    return [version_check(env, "node"), version_check(env, "git"), postgres_check(env)]
