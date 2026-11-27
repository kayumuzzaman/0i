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


MIN_NODE = 26


def node_check(env: Env, argv: list[str] | None = None) -> Check:
    """Reports whether `node` is installed and new enough.

    This starter works, but the minimum is fixed at 26. YOUR CHANGE: read it from
    `argv`. A token of the form `--min-node=N` sets the minimum to N; with no such
    token the minimum stays 26. Other tokens are ignored.

    Contract (the tests check exactly this):
    - node not installed (`env.run` returns None): status "missing", non-empty nextStep.
    - major version below the minimum: status "error", non-empty nextStep, and a detail
      that contains the minimum as a number. Otherwise status "ok", empty nextStep.
    - N must be a positive whole number written with only the ASCII digits 0-9 ("24").
      Anything else raises ValueError whose message contains `--min-node`: "abc", "0",
      "-1", "+5", "2.5", "1e2", "0x10", "24x", " 24" (a space), "٢٤" (non-ASCII digits)
      or an empty value.
    """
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
    if found is None or int(found.group(1)) < MIN_NODE:
        return {
            "name": "node",
            "status": "error",
            "detail": f"{text} is too old; this book needs Node {MIN_NODE} or later",
            "nextStep": f"Install Node {MIN_NODE} and open a new terminal.",
        }
    return {"name": "node", "status": "ok", "detail": text, "nextStep": ""}
