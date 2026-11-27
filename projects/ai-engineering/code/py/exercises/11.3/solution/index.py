"""Exercise 11.3 · a context-isolation layer — the reference solution.

The TypeScript twin lives in ``code/ts/exercises/11.3/solution/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

from typing import TypedDict, cast

#: The kinds of memory a fact can have.
MEMORY_KINDS: tuple[str, ...] = ("episodic", "semantic", "procedural")

#: The date the stored facts carry. The exercise fixes the clock.
FIXED_DATE = "2026-11-21"


class Memory(TypedDict):
    """One remembered fact."""

    id: str
    userId: str
    text: str
    kind: str
    createdAt: str
    scope: str


def _words(text: object) -> list[str]:
    """The words of a text: lowercased, without the characters that are not
    letters or digits."""
    if not isinstance(text, str):
        return []
    out: list[str] = []
    current: list[str] = []
    for character in text.lower():
        if character.isalnum():
            current.append(character)
        elif current:
            out.append("".join(current))
            current = []
    if current:
        out.append("".join(current))
    return out


class MemoryScope:
    """A store of facts, split into scopes.

    The scope is part of the key, not a filter applied afterwards: a lookup in
    one scope never walks the other scopes' facts, so an isolation bug cannot
    hide behind a careful filter.
    """

    def __init__(self, memories: list[Memory] | None = None) -> None:
        """Set the store up.

        - ``memories``: the facts to start with. The store copies them.
        """
        self.memories: list[Memory] = []
        self.counter = 0
        for memory in memories or []:
            self.counter += 1
            self.memories.append(
                {
                    "id": memory.get("id") or f"mem-{self.counter}",
                    "userId": memory["userId"],
                    "text": memory["text"],
                    "kind": memory["kind"],
                    "createdAt": memory.get("createdAt") or FIXED_DATE,
                    "scope": memory["scope"],
                }
            )

    def remember(
        self, scope: object, userId: object, fact: object, kind: str
    ) -> Memory:
        """Remember a fact about a user, inside one task's scope."""
        if not isinstance(scope, str) or not scope.strip():
            raise ValueError("a scope must be a nonblank name")
        if not isinstance(userId, str) or not userId.strip():
            raise ValueError("a user id must be a nonblank string")
        if not isinstance(fact, str) or not fact.strip():
            raise ValueError("a memory needs a nonblank fact")
        if kind not in MEMORY_KINDS:
            raise ValueError(
                f"a memory kind must be one of {', '.join(MEMORY_KINDS)}; got {kind}"
            )
        self.counter += 1
        memory: Memory = {
            "id": f"mem-{self.counter}",
            "userId": userId,
            "text": fact.strip(),
            "kind": kind,
            "createdAt": FIXED_DATE,
            "scope": scope,
        }
        self.memories.append(memory)
        return cast("Memory", dict(memory))

    def recall(self, scope: str, userId: str, query: str) -> list[Memory]:
        """Recall the facts inside one scope that match a query."""
        wanted = _words(query)
        matching = [
            memory
            for memory in self.memories
            if memory["scope"] == scope
            and memory["userId"] == userId
            and all(word in _words(memory["text"]) for word in wanted)
        ]
        return self._sorted(matching)

    def forget(self, scope: str, userId: str, factId: str) -> bool:
        """Forget one fact, inside the scope it was stored under."""
        for index, memory in enumerate(self.memories):
            if (
                memory["id"] == factId
                and memory["scope"] == scope
                and memory["userId"] == userId
            ):
                del self.memories[index]
                return True
        return False

    def list(self, scope: str, userId: str) -> list[Memory]:
        """Every fact in one scope for one user, newest first."""
        return self._sorted(
            [
                memory
                for memory in self.memories
                if memory["scope"] == scope and memory["userId"] == userId
            ]
        )

    def scopes(self) -> list[str]:
        """The scope names that hold at least one fact, sorted."""
        return sorted({memory["scope"] for memory in self.memories})

    def _sorted(self, memories: list[Memory]) -> list[Memory]:
        """The memories, newest first: a later date first, and within one date
        the later one remembered first."""
        indexed = list(enumerate(memories))
        indexed.sort(
            key=lambda pair: (pair[1]["createdAt"], pair[0]), reverse=True
        )
        return [cast("Memory", dict(memory)) for _, memory in indexed]
