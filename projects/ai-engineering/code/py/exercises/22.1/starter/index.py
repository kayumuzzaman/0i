"""Exercise 22.1: Permission Mode Classifier (Warm-up)."""

from __future__ import annotations

from typing import Literal

PermissionMode = Literal["auto", "ask", "deny"]


class PermissionClassifier:
    def classify(self, action: str) -> PermissionMode:
        # TODO: implement classification rules
        return "ask"
