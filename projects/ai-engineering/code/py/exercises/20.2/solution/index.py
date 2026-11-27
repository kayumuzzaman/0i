"""Exercise 20.2 Solution: Shared Context Scratchpad."""

from __future__ import annotations

from typing import TypedDict


class ScratchpadEntry(TypedDict):
    author: str
    note: str


class SharedScratchpad:
    def __init__(self) -> None:
        self.entries: list[ScratchpadEntry] = []
        self.kv: dict[str, str] = {}

    def append_note(self, author: str, note: str) -> None:
        self.entries.append({"author": author, "note": note})

    def get_notes(self) -> list[ScratchpadEntry]:
        return list(self.entries)

    def set_key(self, key: str, value: str) -> None:
        self.kv[key] = value

    def get_key(self, key: str) -> str | None:
        return self.kv.get(key)

    def format_transcript(self) -> str:
        return "\n".join(f"[{e['author']}] {e['note']}" for e in self.entries)
