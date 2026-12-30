"""YOUR CHANGE: build the prompt and keep its versions.

The book's shared prompt layer already does this, in both languages:

    Python:     from shared.prompts import buildPrompt, PromptRegistry
    TypeScript: import { buildPrompt, PromptRegistry } from "../../../shared/prompts/index.ts";

Use it. Do not write a private copy: Chapter 11's context packer and Project B's
triage service use the same module, and a second implementation would put two
different token counts in the book.

While you work, the two functions below are the ones the lab calls. Replace
their bodies with calls into the shared layer.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

#: The parts of a prompt. Every part is optional; a part that is absent or empty
#: contributes no section.
PromptParts = Mapping[str, Any]


def buildPrompt(parts: PromptParts, options: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Build a prompt from its parts.

    The sections always come out in this order: ROLE, TASK, CONTEXT, EXAMPLES,
    CONSTRAINTS, OUTPUT FORMAT. A part that is missing or empty contributes no
    section.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared prompt builder (shared.prompts)"
    )


class PromptRegistry:
    """A registry of prompt versions.

    Registering the same content again under the same id does not create a
    duplicate; registering different content adds the next version and keeps the
    earlier ones, so the history stays inspectable.
    """

    def register(self, id: str, parts: PromptParts) -> dict[str, Any]:
        """Register a prompt under an id and return the version record."""
        raise NotImplementedError(
            "not implemented yet: use the shared prompt registry (shared.prompts)"
        )

    def get(self, id: str, version: int | None = None) -> dict[str, Any] | None:
        """The latest version registered under ``id``, or None when the id is unknown."""
        raise NotImplementedError(
            "not implemented yet: use the shared prompt registry (shared.prompts)"
        )

    def list(self, id: str | None = None) -> list[dict[str, Any]]:
        """Every registered version, in registration order."""
        raise NotImplementedError(
            "not implemented yet: use the shared prompt registry (shared.prompts)"
        )

    def count(self, id: str | None = None) -> int:
        """How many versions are registered, for all ids or for one id."""
        raise NotImplementedError(
            "not implemented yet: use the shared prompt registry (shared.prompts)"
        )

    def ids(self) -> list[str]:
        """The ids that have at least one version, in first-registration order."""
        raise NotImplementedError(
            "not implemented yet: use the shared prompt registry (shared.prompts)"
        )
