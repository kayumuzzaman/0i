import re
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


DEFAULT_MIN_NODE = 26


def min_node(argv: list[str]) -> int:
    """Read `--min-node=N` from argv; default 26."""
    minimum = DEFAULT_MIN_NODE
    for token in argv:
        if not token.startswith("--min-node="):
            continue
        value = token.removeprefix("--min-node=")
        if not re.fullmatch(r"[1-9][0-9]*", value):
            raise ValueError(
                f'--min-node must be a positive whole number, got "{value}"'
            )
        minimum = int(value)
    return minimum


def node_check(env: Env, argv: list[str] | None = None) -> Check:
    """Reports whether `node` is installed and new enough.

    A token `--min-node=N` in `argv` sets the minimum to N (default 26); N must be a
    positive whole number written with only the ASCII digits 0-9, or ValueError mentioning
    `--min-node` is raised.
    """
    minimum = min_node(argv or [])
    result = env.run("node", ["--version"])
    if result is None:
        return {
            "name": "node",
            "status": "missing",
            "detail": "node was not found",
            "nextStep": "Install Node (nvm install 26, or nodejs.org).",
        }
    text = result.stdout.strip()
    found = re.match(r"v?(\d+)\.", text)
    if found is None or int(found.group(1)) < minimum:
        return {
            "name": "node",
            "status": "error",
            "detail": f"{text} is too old; this book needs Node {minimum} or later",
            "nextStep": f"Install Node {minimum} and open a new terminal.",
        }
    return {"name": "node", "status": "ok", "detail": text, "nextStep": ""}
