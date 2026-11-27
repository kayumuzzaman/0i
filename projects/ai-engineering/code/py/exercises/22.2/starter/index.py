"""Exercise 22.2: Resource-bounded execution (Core, Python track).

Delegate the timeout and byte ceiling to the shared process sandbox in
`shared.sandbox`; do not implement them with an in-process thread race.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class BoundedResult:
    output: str
    truncated: bool
    timed_out: bool


class BoundedExecutionGuard:
    def __init__(self, max_output_bytes: int = 1024, timeout_ms: int = 500) -> None:
        self.max_output_bytes = max_output_bytes
        self.timeout_ms = timeout_ms

    def run(self, _command: Any, _input: str = "") -> BoundedResult:
        # TODO: create a sandbox, run the command and map exit codes 124/125 to
        # timed_out/truncated. Always close the sandbox.
        return BoundedResult(output="", truncated=False, timed_out=False)
