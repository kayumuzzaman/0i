"""Lab 22: Sandboxes & Permissions (Starter, Python track).

Implement the wrapper around the shared OS-process sandbox in
`shared.sandbox`, then add a read-only-role policy.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

Role = Literal["read_only"]


@dataclass
class ExecutionResult:
    stdout: str
    stderr: str
    exit_code: int
    timed_out: bool
    duration_ms: int


@dataclass
class EphemeralCredential:
    token: str
    role: Role
    expires_at: int


# The incident data, given: write it to the sandbox as incidents.csv.
INCIDENT_CSV = "id,minutes\n" + "\n".join(
    f"{i},{5 * i}" for i in range(1, 11)
) + "\n"


def is_read_only_script(_script: str) -> bool:
    # TODO: fail closed on SQL mutations, even lowercase or inside a string.
    return True


class LocalSandbox:
    def __init__(
        self, timeout_ms: int = 2000, max_output_bytes: int = 64 * 1024
    ) -> None:
        pass

    @property
    def workdir(self) -> str:
        return ""

    def write_file(self, _relative_path: str, _content: str) -> None:
        pass

    def execute(self, _command: Any) -> ExecutionResult:
        # TODO: delegate to create_sandbox() so a real child process is started.
        return ExecutionResult("", "", 0, False, 0)

    def close(self) -> None:
        pass


class DataAnalysisCodeAgent:
    def __init__(self, sandbox: LocalSandbox) -> None:
        self.sandbox = sandbox

    def analyze_incidents(
        self,
        _script: str,
        _credential: EphemeralCredential | None = None,
        _now_ms: int | None = None,
    ) -> dict[str, Any]:
        # TODO: check the credential, write the script, execute it via the
        # sandbox and parse the metrics the child actually computed.
        return {"summary": "Not implemented"}
