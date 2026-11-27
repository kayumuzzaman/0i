"""Exercise 10.1: watch a prompt grow.

The shared prompt builder already counts the tokens of a prompt and prices it.
This exercise adds one option to it: a "read the docs first" instruction that
goes into the TASK section, so the reader can watch the token count and the cost
move.

YOUR CHANGE: add a ``readTheDocsFirst`` option to ``buildPrompt``.
- When it is true, the TASK section ends with the sentence
  "Read the documentation before you answer."
- When it is false or absent, the TASK section is exactly what it was.
- The sections, the order and the token count come from the shared builder.
  Do not write your own tokenizer.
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
    """Build a prompt from its parts.

    YOUR CHANGE: when ``options["readTheDocsFirst"]`` is true, the TASK section
    must end with ``READ_THE_DOCS_FIRST``. Everything else comes from the shared
    builder.
    """
    options = options or {}
    rest = {key: value for key, value in options.items() if key != "readTheDocsFirst"}
    return shared_build_prompt(parts, rest)


def instructionCost(
    parts: Mapping[str, Any], pricePerMillionTokens: float
) -> dict[str, float]:
    """The change the instruction makes: how many tokens it adds and what it costs.

    YOUR CHANGE: this must build the prompt twice, once with the instruction and
    once without, and report the difference.
    """
    raise NotImplementedError("not implemented yet: build the prompt twice and compare")
