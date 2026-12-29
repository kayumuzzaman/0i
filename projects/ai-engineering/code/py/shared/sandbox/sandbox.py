"""Shared process sandbox (Python track).

A real OS-process sandbox, not a regex denylist and not an in-process toy:

* every command runs as a child process in a fresh temporary working directory;
* the child never sees a shell, so ``;``, ``|``, ``&&`` and ``$(...)`` are
  ordinary argument characters, never executed syntax;
* the binary comes from an allowlist and is spawned by its resolved absolute
  path, so a PATH-planted lookalike cannot be executed;
* the child receives only a minimal environment (no inherited secrets);
* on macOS a kernel Seatbelt profile denies writes outside the workdir and
  denies all network access. That is a process boundary, not a container or
  a VM: it is not a defence against a kernel exploit;
* CPU and file-size limits are applied with setrlimit before exec, a wall-clock
  deadline kills the process group, and output ceilings kill a child that
  prints too much, so a runaway loop or flood cannot exhaust the host.

The TypeScript twin is ``createSandbox(...)/run(command, input)`` with camelCase
options and an ``{exitCode, stdout, stderr, durationMs}`` result.
"""

from __future__ import annotations

import os
import re
import resource
import selectors
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from typing import Any

DEFAULT_ALLOWED_COMMANDS = (
    "node",
    "python3",
    "python",
    "echo",
    "cat",
    "printf",
    "true",
    "false",
)
DENIED_EXIT_CODE = 126
TIMEOUT_EXIT_CODE = 124
OUTPUT_LIMIT_EXIT_CODE = 125
_ENV_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_SHELL_METACHARACTERS = set(";&|`$()<>\n\r")


def _empty_env() -> dict[str, str]:
    return {}


@dataclass(frozen=True)
class SandboxOptions:
    """Construction-time limits. Per-run input is passed to ``run`` as stdin."""

    allowed_commands: tuple[str, ...] | list[str] = DEFAULT_ALLOWED_COMMANDS
    timeout_ms: int = 2000
    max_output_bytes: int = 64 * 1024
    env: dict[str, str] = field(default_factory=_empty_env)
    seatbelt: bool = True
    keep_workdir: bool = False


@dataclass(frozen=True)
class SandboxResult:
    exit_code: int
    stdout: str
    stderr: str
    duration_ms: int


def tokenize(command: str) -> list[str]:
    """Split a command into argv without shell semantics.

    Quotes group tokens; ``;``, ``|``, ``&`` and ``$`` stay literal characters.
    """
    tokens: list[str] = []
    current = ""
    quote: str | None = None
    escaped = False
    started = False
    for char in command:
        if escaped:
            current += char
            started = True
            escaped = False
        elif char == "\\" and quote != "'":
            escaped = True
            started = True
        elif quote is not None:
            if char == quote:
                quote = None
            else:
                current += char
            started = True
        elif char in ("'", '"'):
            quote = char
            started = True
        elif char.isspace():
            if started:
                tokens.append(current)
                current = ""
                started = False
        else:
            current += char
            started = True
    if escaped:
        current += "\\"
    if started:
        tokens.append(current)
    return tokens


def _quote_sbpl(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _framework_root(path: str) -> str | None:
    """Framework Python re-execs Python.app inside its own install root.

    Only that root gets a subpath exec rule. Every other binary gets an exact
    literal rule, so allowing /bin/echo never quietly allows all of /bin.
    """
    marker = "/Frameworks/"
    return path[: path.index(marker)] if marker in path else None


def _write_profile(workdir: str, executables: list[str]) -> str:
    profile_dir = tempfile.mkdtemp(prefix="aieb-profile-")
    lines = [
        "(version 1)",
        "(deny default)",
        "(allow file-read*)",
        *[f"(allow process-exec (literal {_quote_sbpl(p)}))" for p in executables],
        *[
            f"(allow process-exec (subpath {_quote_sbpl(root)}))"
            for root in sorted(
                root
                for root in (_framework_root(p) for p in executables)
                if root is not None
            )
        ],
        "(allow process-fork)",
        "(allow sysctl-read)",
        "(allow mach-lookup)",
        "(allow iokit-open)",
        "(allow user-preference-read)",
        "(allow pseudo-tty)",
        f"(allow file-write* (subpath {_quote_sbpl(workdir)}))",
        "(deny network*)",
    ]
    profile_path = os.path.join(profile_dir, "profile.sb")
    with open(profile_path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    os.chmod(profile_path, 0o600)
    return profile_path


class Sandbox:
    """An isolated, allowlisted, resource-bounded child-process runner."""

    def __init__(self, options: SandboxOptions | None = None) -> None:
        opts = options or SandboxOptions()
        self._opts = opts
        self.workdir = os.path.realpath(tempfile.mkdtemp(prefix="aieb-sbx-"))
        resolved: dict[str, str] = {}
        for name in opts.allowed_commands:
            found = shutil.which(name)
            if found is None:
                continue  # optional defaults may be absent
            # Key by the requested name: /opt/homebrew/bin/python3 resolves to
            # .../python3.15 on macOS.
            resolved[name] = os.path.realpath(found)
        self._allowed = resolved

        self._profile: str | None = None
        if opts.seatbelt and sys.platform == "darwin":
            self._profile = _write_profile(self.workdir, list(resolved.values()))
        self.enforcement = "seatbelt" if self._profile else "process-only"

        runtime_dirs = sorted({os.path.dirname(p) for p in resolved.values()})
        self._env = {
            "PATH": ":".join([*runtime_dirs, "/usr/bin", "/bin"]),
            "HOME": self.workdir,
            "TMPDIR": self.workdir,
            "LANG": "C.UTF-8",
        }
        for key, value in opts.env.items():
            if not _ENV_NAME.match(key):
                raise ValueError(f"Invalid environment variable name: {key}")
            self._env[key] = value

    def _safe_path(self, relative_path: str) -> str:
        if not relative_path or os.path.isabs(relative_path):
            raise ValueError(f"Path must be relative to the sandbox: {relative_path}")
        full = os.path.realpath(os.path.join(self.workdir, relative_path))
        if full != self.workdir and not full.startswith(self.workdir + os.sep):
            raise ValueError(f"Path escapes the sandbox: {relative_path}")
        return full

    def _preexec(self) -> None:
        """Apply rlimits before exec: CPU seconds and file size."""
        cpu_seconds = max(1, -(-self._opts.timeout_ms // 1000))
        for limit, value in (
            (resource.RLIMIT_CPU, cpu_seconds),
            (resource.RLIMIT_FSIZE, max(1024 * 1024, self._opts.max_output_bytes * 64)),
        ):
            try:
                resource.setrlimit(limit, (value, value))
            except (ValueError, OSError):
                pass
        # No RLIMIT_AS: an address-space cap crashes runtimes that reserve large
        # virtual ranges up front (Node's V8 segfaults under it on Linux), and
        # the TypeScript sandbox sets none either. CPU, file size, the wall-clock
        # deadline and the output ceiling still bound the child.

    def run(self, command: str | dict[str, Any] | list[str], input: str = "") -> SandboxResult:
        """Run ``command`` with ``input`` on stdin and capture the real result."""
        started = time.monotonic()
        if isinstance(command, str):
            argv = tokenize(command)
        elif isinstance(command, dict):
            argv = list(command["argv"])
        else:
            argv = list(command)
        binary = os.path.basename(argv[0]) if argv else ""
        executable = self._allowed.get(binary)
        if executable is None:
            return SandboxResult(
                exit_code=DENIED_EXIT_CODE,
                stdout="",
                stderr=f"PermissionDenied: command '{binary}' is not on the allowlist",
                duration_ms=0,
            )

        spawn_argv = (
            ["/usr/bin/sandbox-exec", "-f", self._profile, executable, *argv[1:]]
            if self._profile
            else [executable, *argv[1:]]
        )
        proc = subprocess.Popen(
            spawn_argv,
            cwd=self.workdir,
            env=self._env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
            # No interpreter threads are running here; rlimits must be applied
            # in the child before exec, which preexec_fn is the stdlib hook for.
            preexec_fn=self._preexec,  # noqa: PLW1509
        )
        assert proc.stdin is not None
        assert proc.stdout is not None
        assert proc.stderr is not None

        stdout = ""
        stderr = ""
        killed = False
        limited = False
        selector = selectors.DefaultSelector()

        def kill() -> None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                proc.kill()

        for stream, name in ((proc.stdout, "stdout"), (proc.stderr, "stderr")):
            os.set_blocking(stream.fileno(), False)
            selector.register(stream, selectors.EVENT_READ, name)
        # The input goes through the same loop: a program that does not read would block a
        # plain write once the pipe is full, and no deadline would be checked.
        pending = memoryview(input.encode("utf-8"))
        os.set_blocking(proc.stdin.fileno(), False)
        selector.register(proc.stdin, selectors.EVENT_WRITE, "stdin")

        deadline = started + self._opts.timeout_ms / 1000.0
        try:
            while selector.get_map():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    killed = True
                    kill()
                    break
                for key, _ in selector.select(min(remaining, 0.05)):
                    name = key.data
                    if name == "stdin":
                        try:
                            pending = pending[os.write(key.fd, pending[:65536]) :]
                        except BlockingIOError:
                            continue
                        except OSError:
                            pending = pending[:0]  # the program closed its input: that is fine
                        if not pending:
                            selector.unregister(key.fileobj)
                            proc.stdin.close()
                        continue
                    try:
                        chunk = os.read(key.fd, 65536)
                    except BlockingIOError:
                        continue
                    if not chunk:
                        selector.unregister(key.fileobj)
                        continue
                    text = chunk.decode("utf-8", errors="replace")
                    current = stdout if name == "stdout" else stderr
                    if len(current) + len(text) > self._opts.max_output_bytes:
                        room = max(0, self._opts.max_output_bytes - len(current))
                        if name == "stdout":
                            stdout += text[:room]
                        else:
                            stderr += text[:room]
                        limited = True
                        kill()
                    elif name == "stdout":
                        stdout += text
                    else:
                        stderr += text
                if proc.poll() is not None and not selector.get_map():
                    break
        finally:
            selector.close()
            for stream in (proc.stdin, proc.stdout, proc.stderr):
                stream.close()

        try:
            code = proc.wait(timeout=1)
        except subprocess.TimeoutExpired:
            kill()
            code = proc.wait(timeout=1)
        duration_ms = int((time.monotonic() - started) * 1000)
        note = ""
        if killed:
            code = TIMEOUT_EXIT_CODE
            note = f"\nExecutionTimedOut: command exceeded {self._opts.timeout_ms}ms ceiling"
        elif limited:
            code = OUTPUT_LIMIT_EXIT_CODE
            note = f"\nOutputLimit: captured output exceeded {self._opts.max_output_bytes} bytes"
        return SandboxResult(code, stdout, stderr + note, duration_ms)

    def write_file(self, relative_path: str, content: str) -> None:
        full = self._safe_path(relative_path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as handle:
            handle.write(content)

    def read_file(self, relative_path: str) -> str:
        with open(self._safe_path(relative_path), encoding="utf-8") as handle:
            return handle.read()

    def delete_file(self, relative_path: str) -> None:
        os.unlink(self._safe_path(relative_path))

    def list_files(self) -> list[str]:
        out: list[str] = []
        for root, _dirs, files in os.walk(self.workdir):
            for name in files:
                out.append(os.path.relpath(os.path.join(root, name), self.workdir))
        return sorted(out)

    def file_exists(self, relative_path: str) -> bool:
        return os.path.exists(self._safe_path(relative_path))

    def close(self) -> None:
        if not self._opts.keep_workdir:
            shutil.rmtree(self.workdir, ignore_errors=True)
        if self._profile:
            shutil.rmtree(os.path.dirname(self._profile), ignore_errors=True)


def create_sandbox(options: SandboxOptions | None = None) -> Sandbox:
    """Create an isolated process sandbox with a fresh temporary working dir."""
    return Sandbox(options)
