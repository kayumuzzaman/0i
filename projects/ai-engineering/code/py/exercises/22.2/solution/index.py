"""Exercise 22.2 Solution: resource-bounded execution (Python track).

The timeout and byte ceiling are enforced by the shared OS-process sandbox:
the child is killed at the deadline and killed again if it floods stdout.
There is no in-process thread that can leave a runaway function alive.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.sandbox import SandboxOptions, create_sandbox


@dataclass
class BoundedResult:
    output: str
    truncated: bool
    timed_out: bool


class BoundedExecutionGuard:
    def __init__(self, max_output_bytes: int = 1024, timeout_ms: int = 500) -> None:
        self.max_output_bytes = max_output_bytes
        self.timeout_ms = timeout_ms

    def run(
        self, command: str | list[str] | dict[str, Any], input: str = ""
    ) -> BoundedResult:
        sandbox = create_sandbox(
            SandboxOptions(
                max_output_bytes=self.max_output_bytes, timeout_ms=self.timeout_ms
            )
        )
        try:
            result = sandbox.run(command, input)
            return BoundedResult(
                output=result.stdout,
                truncated=result.exit_code == 125,
                timed_out=result.exit_code == 124,
            )
        finally:
            sandbox.close()
