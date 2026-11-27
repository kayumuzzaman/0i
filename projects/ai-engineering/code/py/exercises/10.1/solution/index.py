"""Exercise 10.1, the reference solution: watch a prompt grow.

The shared builder does the counting; this file only adds the instruction to the
TASK section and compares the two prompts.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from shared.prompts import BuiltPrompt
from shared.prompts import buildPrompt as shared_build_prompt

#: The instruction the option adds to the TASK section.
READ_THE_DOCS_FIRST = "Read the documentation before you answer."


def buildPrompt(
    parts: Mapping[str, Any], options: Mapping[str, Any] | None = None
) -> BuiltPrompt:
    """Build a prompt from its parts, optionally adding the "read the docs first"
    instruction to the TASK section."""
    options = options or {}
    read_the_docs_first = bool(options.get("readTheDocsFirst", False))
    rest = {key: value for key, value in options.items() if key != "readTheDocsFirst"}
    if not read_the_docs_first:
        return shared_build_prompt(parts, rest)
    task = str(parts.get("task") or "")
    with_instruction = (
        READ_THE_DOCS_FIRST
        if not task
        else f"{task.strip()} {READ_THE_DOCS_FIRST}"
    )
    return shared_build_prompt({**parts, "task": with_instruction}, rest)


def instructionCost(
    parts: Mapping[str, Any], pricePerMillionTokens: float
) -> dict[str, float]:
    """The change the instruction makes: how many tokens it adds and what it costs."""
    without = buildPrompt(parts, {"pricePerMillionTokens": pricePerMillionTokens})
    with_instruction = buildPrompt(
        parts,
        {"pricePerMillionTokens": pricePerMillionTokens, "readTheDocsFirst": True},
    )
    return {
        "tokens": with_instruction["tokens"],
        "cost": with_instruction["estimatedCost"],
        "tokensAdded": with_instruction["tokens"] - without["tokens"],
        "costAdded": with_instruction["estimatedCost"] - without["estimatedCost"],
    }
