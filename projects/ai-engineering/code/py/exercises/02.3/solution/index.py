import json
from collections.abc import Callable
from typing import Any, Literal, Protocol, TypedDict, cast

Status = Literal["ok", "missing", "optional-missing", "error"]
STATUSES = ("ok", "missing", "optional-missing", "error")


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
    return [version_check(env, "node"), version_check(env, "git")]


def exit_code(checks: list[Check]) -> int:
    return 1 if any(c["status"] in ("missing", "error") for c in checks) else 0


def render_text(checks: list[Check]) -> str:
    return "".join(f"{c['status']} {c['name']}: {c['detail']}\n" for c in checks)


def fail(path: str, why: str) -> ValueError:
    return ValueError(f"{path}: {why}")


def only_keys(obj: dict[str, Any], allowed: list[str], prefix: str) -> None:
    for key in obj:
        if key not in allowed:
            raise fail(f"{prefix}{key}", "unexpected key")


def validate_check(value: Any, index: int) -> Check:
    at = f"checks[{index}]"
    if not isinstance(value, dict):
        raise fail(at, "must be an object")
    value = cast(dict[str, Any], value)
    only_keys(value, ["name", "status", "detail", "nextStep"], f"{at}.")
    name, status = value.get("name"), value.get("status")
    detail, next_step = value.get("detail"), value.get("nextStep")
    if not isinstance(name, str) or not name.strip():
        raise fail(f"{at}.name", "must be a non-blank string")
    if not isinstance(status, str) or status not in STATUSES:
        raise fail(f"{at}.status", f"must be one of {', '.join(STATUSES)}")
    if not isinstance(detail, str):
        raise fail(f"{at}.detail", "must be a string")
    if not isinstance(next_step, str):
        raise fail(f"{at}.nextStep", "must be a string")
    if status != "ok" and next_step == "":
        raise fail(f"{at}.nextStep", "must not be empty unless the status is ok")
    return {"name": name, "status": status, "detail": detail, "nextStep": next_step}  # type: ignore[typeddict-item]


def validate_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise fail("report", "must be an object")
    value = cast(dict[str, Any], value)
    only_keys(value, ["schemaVersion", "ok", "checks"], "")
    version = value.get("schemaVersion")
    if type(version) is not int or version != 1:
        raise fail("schemaVersion", "must be 1")
    if not isinstance(value.get("ok"), bool):
        raise fail("ok", "must be a boolean")
    raw = value.get("checks")
    if not isinstance(raw, list):
        raise fail("checks", "must be an array")
    checks = [validate_check(c, i) for i, c in enumerate(cast(list[Any], raw))]
    return {"schemaVersion": 1, "ok": value["ok"], "checks": checks}


def doctor_cli(argv: list[str], env: Env) -> CliResult:
    checks = run_doctor(env)
    code = exit_code(checks)
    if "--json" not in argv:
        return {"code": code, "stdout": render_text(checks)}
    report = validate_report({"schemaVersion": 1, "ok": code == 0, "checks": checks})
    return {"code": code, "stdout": json.dumps(report) + "\n"}
