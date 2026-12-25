"""Exercise 22.1: Permission Mode Classifier (Warm-up)."""

from __future__ import annotations

from typing import Literal

PermissionMode = Literal["auto", "ask", "deny"]


class PermissionClassifier:
    def classify(self, action: str) -> PermissionMode:
        """Classify a shell command or SQL query into auto, ask, or deny.

        Look at every word: `cat README.md /etc/passwd` and `git branch -D main` start
        like read-only commands and are not.
        """
        # TODO: implement classification rules
        return "ask"
