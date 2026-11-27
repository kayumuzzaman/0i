"""Lab 02: the doctor. Every probe goes through the injected `Env`, so the tests can
pretend any machine you like. env.py has the real one that run.py uses.

Checkpoints (the tests are in ../tests/test_doctor.py):
  1. The five required tools: node 26+, pnpm, python 3.13, uv, git.
     Absent -> "missing". Present but wrong (old Node, other Python) -> "error".
     Python is also "ok" when `uv python find 3.13` succeeds: uv can supply it.
  2. The optional tools: docker (installed AND daemon up), ollama (installed AND
     server answering), jupyter, the Deno kernel, Codespaces, the two API keys and
     `compose.yaml`. Anything wrong is "optional-missing" with a non-empty nextStep.
     No check may raise, even if env.run itself raises.
  3. exit_code(): 1 only when a REQUIRED check is "missing" or "error", else 0.
     render(): one block per check. Keys are reported present or absent only: a
     key's value must never appear in a Check or in the rendered text.
"""

from collections.abc import Callable, Mapping
from typing import Literal, Protocol, TypedDict

# region env
Status = Literal["ok", "missing", "optional-missing", "error"]


class Check(TypedDict):
    name: str
    status: Status
    detail: str
    nextStep: str  # empty only when status is "ok"


class RunResult(Protocol):
    @property
    def code(self) -> int: ...
    @property
    def stdout(self) -> str: ...


class Env(Protocol):
    @property
    def run(
        self,
    ) -> Callable[[str, list[str]], RunResult | None]: ...  # None: not installed
    @property
    def environ(self) -> Mapping[str, str]: ...  # read for presence only
    @property
    def exists(self) -> Callable[[str], bool]: ...
    @property
    def port_open(self) -> Callable[[str, int], bool]: ...
    @property
    def http_status(self) -> Callable[[str], int | None]: ...  # None: nothing answered


# endregion env


REQUIRED = ("node", "pnpm", "python", "uv", "git")


def probe(env: Env, cmd: str, args: list[str]) -> RunResult | None:
    try:
        return env.run(cmd, args)
    except Exception:  # noqa: BLE001 - a probe must never crash the doctor
        return None


def check(name: str, status: Status, detail: str, next_step: str = "") -> Check:
    return {"name": name, "status": status, "detail": detail, "nextStep": next_step}


def absent(name: str, detail: str, next_step: str) -> Check:
    return check(
        name, "missing" if name in REQUIRED else "optional-missing", detail, next_step
    )


def check_node(env: Env) -> Check:
    """A finished example to copy from: checkpoint 1 for node."""
    result = probe(env, "node", ["--version"])
    if result is None:
        return absent(
            "node",
            "node was not found",
            "Install Node 26 (nvm install 26, or nodejs.org).",
        )
    text = result.stdout.strip()
    digits = text.removeprefix("v").split(".")[0]
    if not digits.isdigit() or int(digits) < 26:
        return check(
            "node",
            "error",
            f"{text} is too old; this book needs Node 26 or later",
            "Install Node 26 (nvm install 26) and open a new terminal.",
        )
    return check("node", "ok", text)


def run_doctor(env: Env) -> list[Check]:
    # TODO checkpoint 1: pnpm, python, uv, git (see check_node for the pattern).
    # TODO checkpoint 2: the optional tools, each wrapped so it can never raise.
    return [check_node(env)]


def exit_code(checks: list[Check]) -> int:
    raise NotImplementedError(
        "TODO checkpoint 3: return 1 only for a failed required tool"
    )


def render(checks: list[Check]) -> str:
    raise NotImplementedError(
        "TODO checkpoint 3: one block per check, never a key value"
    )
