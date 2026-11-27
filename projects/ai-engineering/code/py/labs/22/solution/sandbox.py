"""Lab 22: Sandboxed data-analysis code agent (solution, Python track).

The boundary is the shared OS-process sandbox, not this file: a child runs in a
temporary workdir with an allowlisted binary, no shell, a hard timeout and an
output ceiling; on macOS the kernel denies writes outside the workdir and
denies network access. This wrapper adds a read-only-role policy on top. A
container or cloud backend is the upgrade for a stronger boundary.
"""

from __future__ import annotations

import json
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.sandbox import Sandbox, SandboxOptions, create_sandbox

Role = Literal["read_only"]
_MUTATION_RE = re.compile(
    r"\b(insert|drop|update|delete|truncate|alter|create|grant|revoke|copy|merge)\b",
    re.IGNORECASE,
)

INCIDENT_CSV = "id,minutes\n" + "\n".join(
    f"{i},{5 * i}" for i in range(1, 11)
) + "\n"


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


def is_read_only_script(script: str) -> bool:
    """Defence in depth for the read-only *role*; the boundary is elsewhere."""
    return _MUTATION_RE.search(script) is None


class LocalSandbox:
    def __init__(
        self, timeout_ms: int = 2000, max_output_bytes: int = 64 * 1024
    ) -> None:
        self.inner: Sandbox = create_sandbox(
            SandboxOptions(timeout_ms=timeout_ms, max_output_bytes=max_output_bytes)
        )

    @property
    def workdir(self) -> str:
        return self.inner.workdir

    def write_file(self, relative_path: str, content: str) -> None:
        self.inner.write_file(relative_path, content)

    def execute(
        self, command: str | list[str] | dict[str, Any]
    ) -> ExecutionResult:
        result = self.inner.run(command)
        return ExecutionResult(
            stdout=result.stdout,
            stderr=result.stderr,
            exit_code=result.exit_code,
            timed_out=result.exit_code == 124,
            duration_ms=result.duration_ms,
        )

    def close(self) -> None:
        self.inner.close()


class DataAnalysisCodeAgent:
    def __init__(self, sandbox: LocalSandbox) -> None:
        self.sandbox = sandbox

    def analyze_incidents(
        self,
        script: str,
        credential: EphemeralCredential | None = None,
        now_ms: int | None = None,
    ) -> dict[str, Any]:
        if now_ms is None:
            now_ms = int(time.time() * 1000)
        if credential is not None:
            if now_ms >= credential.expires_at:
                raise RuntimeError("CredentialExpired: Token is expired.")
            if not is_read_only_script(script):
                raise RuntimeError(
                    "PermissionDenied: Read-only credential cannot execute mutations."
                )

        # The untrusted analysis code and its fixture are real files in the
        # real sandbox workdir; the metrics are computed by the child process.
        self.sandbox.write_file("incidents.csv", INCIDENT_CSV)
        self.sandbox.write_file("analysis.py", script)
        executed = self.sandbox.execute(["python3", "analysis.py"])
        if executed.exit_code != 0:
            raise RuntimeError(f"ExecutionFailed: {executed.stderr}")
        return {"summary": "Analysis complete", "result": json.loads(executed.stdout)}
