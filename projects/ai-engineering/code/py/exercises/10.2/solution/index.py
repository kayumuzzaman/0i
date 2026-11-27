"""Exercise 10.2, the reference solution: a prompt registry that refuses to lie
about its history.

The content hash comes from the shared layer (``shared.prompts``), so a version
is identified the same way everywhere in the book.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from shared.prompts import promptHash


class VersionedRegistry:
    """A prompt registry that refuses to overwrite a version with other content."""

    def __init__(self) -> None:
        self._versions: list[dict[str, Any]] = []

    def register(self, id: str, parts: Mapping[str, Any]) -> dict[str, Any]:
        """Register a prompt under an id and return the version record."""
        hash_value = promptHash(parts)
        mine = [entry for entry in self._versions if entry["id"] == id]
        if mine and mine[-1]["hash"] == hash_value:
            return mine[-1]
        record: dict[str, Any] = {
            "id": id,
            "version": len(mine) + 1,
            "hash": hash_value,
            "parts": parts,
        }
        self._versions.append(record)
        return record

    def register_version(
        self, id: str, version: int, parts: Mapping[str, Any]
    ) -> dict[str, Any]:
        """Pin a version number explicitly.

        Refuses with a ``ValueError`` when that version number is taken by
        different content ("version N of ID already holds different content") or
        is above the highest one registered ("version N of ID does not exist
        yet").
        """
        hash_value = promptHash(parts)
        mine = [entry for entry in self._versions if entry["id"] == id]
        taken = next((entry for entry in mine if entry["version"] == version), None)
        if taken is not None:
            if taken["hash"] == hash_value:
                return taken
            raise ValueError(f"version {version} of {id} already holds different content")
        if version > len(mine) + 1:
            raise ValueError(f"version {version} of {id} does not exist yet")
        record: dict[str, Any] = {
            "id": id,
            "version": version,
            "hash": hash_value,
            "parts": parts,
        }
        self._versions.append(record)
        return record

    def list(self, id: str | None = None) -> list[dict[str, Any]]:
        """Every registered version, in registration order."""
        if id is None:
            return list(self._versions)
        return [entry for entry in self._versions if entry["id"] == id]

    def get(self, id: str, version: int) -> dict[str, Any] | None:
        """The version with this number, or None."""
        return next(
            (
                entry
                for entry in self._versions
                if entry["id"] == id and entry["version"] == version
            ),
            None,
        )

    def live(self) -> list[dict[str, Any]]:
        """Which versions are live, newest first."""
        return [
            {"id": entry["id"], "version": entry["version"]}
            for entry in reversed(self._versions)
        ]
