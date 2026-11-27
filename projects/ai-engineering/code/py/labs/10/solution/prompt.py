"""The solution: the book's shared prompt layer, used as it is.

There is no private copy here. ``code/py/shared/prompts/`` holds the one
implementation Chapter 10, Chapter 11 and Project B all use, and its TypeScript
twin lives at ``code/ts/shared/prompts/``. This file only re-exports it, so the
lab's call sites read the same in both languages.
"""

from __future__ import annotations

from shared.prompts import (
    SECTION_ORDER,
    PromptRegistry,
    buildPrompt,
    canonicalText,
    estimateTokens,
    promptHash,
    utf8ByteLength,
)

__all__ = [
    "SECTION_ORDER",
    "PromptRegistry",
    "buildPrompt",
    "canonicalText",
    "estimateTokens",
    "promptHash",
    "utf8ByteLength",
]
