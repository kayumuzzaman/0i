"""Exercise 20.2 Starter: Shared Context Scratchpad."""

from __future__ import annotations

from typing import TypedDict


class ScratchpadEntry(TypedDict):
    author: str
    note: str


class SharedScratchpad:
    def __init__(self) -> None:
        pass

    def append_note(self, _author: str, _note: str) -> None:
        # TODO: Append note
        pass

    def get_notes(self) -> list[ScratchpadEntry]:
        # TODO: Return notes list
        return []

    def set_key(self, _key: str, _value: str) -> None:
        # TODO: Store key value
        pass

    def get_key(self, _key: str) -> str | None:
        # TODO: Retrieve key value
        return None

    def format_transcript(self) -> str:
        # TODO: Format entries as "[author] note"
        return ""
