"""The shared process sandbox, Python track.

Import from a chapter example, a lab, an exercise or a project:

    from shared.sandbox import create_sandbox

    sandbox = create_sandbox(SandboxOptions(timeout_ms=1000))
    result = sandbox.run(["python3", "-c", "print(42)"])

The TypeScript twin is ``createSandbox(...)/run(command, input)`` with camelCase
options and an ``{exitCode, stdout, stderr, durationMs}`` result.
"""

from shared.sandbox.sandbox import (
    DEFAULT_ALLOWED_COMMANDS,
    DENIED_EXIT_CODE,
    OUTPUT_LIMIT_EXIT_CODE,
    TIMEOUT_EXIT_CODE,
    Sandbox,
    SandboxOptions,
    SandboxResult,
    create_sandbox,
    tokenize,
)

__all__ = [
    "DEFAULT_ALLOWED_COMMANDS",
    "DENIED_EXIT_CODE",
    "OUTPUT_LIMIT_EXIT_CODE",
    "TIMEOUT_EXIT_CODE",
    "Sandbox",
    "SandboxOptions",
    "SandboxResult",
    "create_sandbox",
    "tokenize",
]
