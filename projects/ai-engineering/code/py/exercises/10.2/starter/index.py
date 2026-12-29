"""Exercise 10.2: a prompt registry that refuses to lie about its history.

The shared registry in ``shared.prompts`` keeps a version history: registering
the same content again returns the version it already holds, and different
content adds the next version. This exercise puts a stricter rule on top: a
version number is a promise, so registering *different* content under an id and
version that already exists is an error, not a silent overwrite.

YOUR CHANGE: implement ``VersionedRegistry``.
- ``register(id, parts)`` returns the version record for that content.
  Registering content that is already registered under that id returns the
  existing version, unchanged.
- Registering different content under an id that has no versions yet creates
  version 1.
- Registering different content under an id that already has versions creates
  the next version number and keeps the earlier ones.
- ``register_version(id, version, parts)`` pins a version number explicitly. It
  refuses with a ``ValueError`` whose message is exactly
  "version 2 of triage already holds different content" when that version
  number is taken by different content, and with a ``ValueError`` whose message
  is exactly "version 2 of triage does not exist yet" when the version number is
  above the highest one registered.
  Registering the *same* content under the same version number is allowed and
  returns that version.
- ``live()`` reports which versions are live: the ids and version numbers that
  are registered, newest first, as ``{"id": id, "version": version}`` dicts.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from shared.prompts import promptHash

#: The shared content hash, given: a record's ``hash`` is ``promptHash(parts)``.
__all__ = ["VersionedRegistry", "promptHash"]


class VersionedRegistry:
    """A prompt registry that refuses to overwrite a version with other content."""

    def register(self, id: str, parts: Mapping[str, Any]) -> dict[str, Any]:
        """Register a prompt under an id and return the version record."""
        raise NotImplementedError("not implemented yet")

    def register_version(
        self, id: str, version: int, parts: Mapping[str, Any]
    ) -> dict[str, Any]:
        """Pin a version number explicitly.

        Refuses with a ``ValueError`` when that version number is taken by
        different content ("version N of ID already holds different content") or
        is above the highest one registered ("version N of ID does not exist
        yet").
        """
        raise NotImplementedError("not implemented yet")

    def list(self, id: str | None = None) -> list[dict[str, Any]]:
        """Every registered version, in registration order."""
        raise NotImplementedError("not implemented yet")

    def get(self, id: str, version: int) -> dict[str, Any] | None:
        """The version with this number, or None."""
        raise NotImplementedError("not implemented yet")

    def live(self) -> list[dict[str, Any]]:
        """Which versions are live, newest first."""
        raise NotImplementedError("not implemented yet")
