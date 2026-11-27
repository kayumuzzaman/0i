"""The real environment for lab 02: what `run.py` hands to your doctor.

The types your doctor depends on (`Env`, `RunResult`, `Check`) are declared at the top
of `starter/index.py`. Every probe goes through the injected `Env`, so the tests can
pretend any machine; this module is the version that really looks at yours.
"""

import os
import socket
import subprocess
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class RunResult:
    code: int
    stdout: str


@dataclass(frozen=True)
class Env:
    run: Callable[[str, list[str]], RunResult | None]
    environ: Mapping[str, str]
    exists: Callable[[str], bool]
    port_open: Callable[[str, int], bool]
    http_status: Callable[[str], int | None]


def real_env() -> Env:
    def run(cmd: str, args: list[str]) -> RunResult | None:
        try:
            done = subprocess.run(
                [cmd, *args], capture_output=True, text=True, timeout=8, check=False
            )
        except FileNotFoundError:
            return None
        except subprocess.TimeoutExpired:
            return RunResult(1, "")
        return RunResult(done.returncode, done.stdout)

    def port_open(host: str, port: int) -> bool:
        try:
            with socket.create_connection((host, port), timeout=1):
                return True
        except OSError:
            return False

    def http_status(url: str) -> int | None:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as response:
                return int(response.status)
        except urllib.error.HTTPError as error:
            return error.code
        except (urllib.error.URLError, OSError, ValueError):
            return None

    return Env(
        run=run,
        environ=dict(os.environ),
        exists=lambda path: Path(path).exists(),
        port_open=port_open,
        http_status=http_status,
    )
