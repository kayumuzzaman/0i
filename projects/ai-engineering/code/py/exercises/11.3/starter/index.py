"""Exercise 11.3 · a context-isolation layer.

A single memory store for every task is a leak waiting to happen. The chat
that handles invoices must not be able to read the facts the assistant
collected about a medical appointment, and the recruiter's assistant must not
see the developer's facts.

This exercise is the **stretch** one: it asks you to build the isolation
layer itself, so the isolation is a property of the code rather than a
convention.

YOUR TASK: implement ``MemoryScope``. The signatures and the error types are
fixed by the docstrings below and by the tests; the starter raises
``NotImplementedError`` everywhere.

The TypeScript twin lives in ``code/ts/exercises/11.3/starter/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

from typing import TypedDict

#: The kinds of memory a fact can have.
MEMORY_KINDS: tuple[str, ...] = ("episodic", "semantic", "procedural")

#: The date the stored facts carry. The exercise fixes the clock.
FIXED_DATE = "2026-11-21"


class Memory(TypedDict):
    """One remembered fact."""

    #: The fact's identifier.
    id: str
    #: Who the fact is about.
    userId: str
    #: The fact itself, as one sentence.
    text: str
    #: Which kind of memory it is.
    kind: str
    #: When the fact was remembered, as an ISO date such as "2026-11-21".
    createdAt: str
    #: The scope the fact was stored under.
    scope: str


class MemoryScope:
    """A store of facts, split into scopes.

    A scope is a ``userId`` **and** a task name. Two tasks never see each
    other's facts, even for the same user.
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
        self, scope: str, userId: str, fact: str, kind: str
    ) -> Memory:
        """Remember a fact about a user, inside one task's scope.

        - ``scope`` is the task name, such as "invoices" or "recruiting". It
          must be a nonblank string: else raise ValueError.
        - ``userId`` must be a nonblank string: else raise ValueError.
        - ``fact`` must be a nonblank string: else raise ValueError.
        - ``kind`` must be "episodic", "semantic" or "procedural": else raise
          ValueError.
        - The returned memory has an id of the form ``mem-1``, ``mem-2``, ... in
          the order the facts were remembered across every scope, the given
          ``userId``, the trimmed ``fact`` as its ``text``, the ``kind``, a
          ``createdAt`` of ``2026-11-21``, and the ``scope`` it was stored
          under.
        """
        _ = (scope, userId, fact, kind)
        raise NotImplementedError("Implement exercise 11.3 remember")

    def recall(self, scope: str, userId: str, query: str) -> list[Memory]:
        """Recall the facts inside one scope that match a query.

        - Only facts in that scope are considered: a fact stored under another
          scope is never returned, even when the user and the query match.
        - The matching rule is Lab 11's: the query and the fact are compared
          word by word; both are lowercased, every character that is not a
          letter or a digit is removed, and the fact matches when every word
          of the query is one of the fact's words, in any order.
        - An empty query recalls every fact in the scope for the user.
        - The facts come back newest first: a later ``createdAt`` first, and
          within one date the later one remembered first.
        """
        _ = (scope, userId, query)
        raise NotImplementedError("Implement exercise 11.3 recall")

    def forget(self, scope: str, userId: str, factId: str) -> bool:
        """Forget one fact.

        - A fact may only be forgotten inside the scope it was stored under:
          forgetting it from another scope returns False.
        - Returns True when a fact was removed, False when there was no such
          fact in that scope for that user.
        """
        _ = (scope, userId, factId)
        raise NotImplementedError("Implement exercise 11.3 forget")

    def list(self, scope: str, userId: str) -> list[Memory]:
        """Every fact in one scope for one user, newest first."""
        _ = (scope, userId)
        raise NotImplementedError("Implement exercise 11.3 list")

    def scopes(self) -> list[str]:
        """The scope names that hold at least one fact.

        The names come back sorted, so the list is the same every time.
        """
        raise NotImplementedError("Implement exercise 11.3 scopes")
