"""The shared prompt registry: a prompt's version history, kept so that a ticket
can be re-triaged with an older prompt and the difference measured.

The TypeScript twin lives in ``code/ts/shared/prompts/registry.ts``. The two
agree name for name, argument for argument, and value for value.

Everything here is pure: no clock, no I/O, no network, no dependencies. The
registry is an in-memory list of versions; nothing is written to disk.
"""

from __future__ import annotations

from typing import TypedDict, cast

from shared.prompts.builder import PromptParts, promptHash


class PromptVersion(TypedDict):
    """One registered version of a prompt."""

    id: str
    version: int
    hash: str
    parts: PromptParts


class PromptRegistry:
    """A registry of prompt versions.

    **The rules.**
    - ``register(id, parts)`` adds a version and returns it.
    - Registering the same content again under the same id does **not** create a
      duplicate: the registry returns the version it already holds.
    - Registering different content under the same id creates the next version.
      The earlier versions stay, so the history is inspectable.
    - ``get(id)`` returns the latest version, or ``None`` for an id that was
      never registered.
    - ``list()`` returns every version, in registration order. ``list(id)``
      returns only that id's versions.
    """

    def __init__(self) -> None:
        self._versions: list[PromptVersion] = []

    def register(self, id: object, parts: object) -> PromptVersion:
        """Register a prompt under an id and return the version record.

        Registering content that is already the latest version for that id returns
        that version unchanged; registering different content adds the next
        version.
        """
        if not isinstance(id, str) or not id.strip():
            raise TypeError("id must be a nonempty string")
        hash_value = promptHash(parts)
        versions = [version for version in self._versions if version["id"] == id]
        if versions and versions[-1]["hash"] == hash_value:
            return versions[-1]
        version: PromptVersion = {
            "id": id,
            "version": len(versions) + 1,
            "hash": hash_value,
            "parts": cast("PromptParts", parts),
        }
        self._versions.append(version)
        return version

    def get(self, id: object, version: int | None = None) -> PromptVersion | None:
        """The latest version registered under ``id``, or ``None``.

        Pass a ``version`` number to fetch that exact version instead.
        """
        if not isinstance(id, str):
            raise TypeError("id must be a string")
        versions = [entry for entry in self._versions if entry["id"] == id]
        if version is None:
            return versions[-1] if versions else None
        if isinstance(version, bool) or version < 1:
            # The TypeScript twin raises a RangeError here; Python's name for
            # the same thing is a ValueError, the way Appendix E does it too.
            raise ValueError("version must be a positive integer")
        for entry in versions:
            if entry["version"] == version:
                return entry
        return None

    def list(self, id: object | None = None) -> list[PromptVersion]:
        """Every registered version, in registration order.

        With an ``id``, only that id's versions, oldest first.
        """
        if id is None:
            return list(self._versions)
        if not isinstance(id, str):
            raise TypeError("id must be a string")
        return [entry for entry in self._versions if entry["id"] == id]

    def count(self, id: object | None = None) -> int:
        """How many versions are registered, for all ids or for one id."""
        return len(self.list(id))

    def ids(self) -> list[str]:
        """The ids that have at least one version, in first-registration order."""
        seen: list[str] = []
        for version in self._versions:
            if version["id"] not in seen:
                seen.append(version["id"])
        return seen
