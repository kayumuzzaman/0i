"""Lab 11 · context engineering and memory.

Three pieces, all offline and all pure enough to test:

1. ``MemoryStore`` — remembers facts about a user across sessions, recalls the
   ones that match a query, and forgets one on request.
2. ``packContext`` — fits a set of context sources into a token budget, and
   says what it dropped and why.
3. ``compact`` — summarises older turns and keeps the recent ones verbatim.

YOUR TASK: implement the three. The signatures and the error types are fixed by
the docstrings below and by the checkpoint tests; the starter raises
``NotImplementedError`` everywhere.

The token count is the shared one from ``code/py/shared/prompts/builder.py``:
``estimateTokens(text) = ceil(utf8 bytes / 4)``. Use it; do not write a second
token counter. The TypeScript twin lives in ``code/ts/labs/11/starter/index.ts``
and the two agree name for name and value for value.

The Python spellings are the plan's: ``packContext``, ``MemoryStore``,
``compact``. The PEP 8 aliases (``pack_context`` and friends) are provided by
the solution; the starter keeps the plan's spelling so both tracks read the
same at the call site.
"""

from __future__ import annotations

from typing import Any, Literal, TypedDict

MemoryKind = Literal["episodic", "semantic", "procedural"]

#: The three kinds, in the order the chapter lists them.
MEMORY_KINDS: tuple[str, ...] = ("episodic", "semantic", "procedural")

#: The role line every system section carries.
SYSTEM_ROLE = "You are a careful assistant."

#: The task line a system section carries when the policy does not give one.
DEFAULT_SYSTEM_TASK = (
    "Answer using only the context below, and say when the context is not enough."
)


class Memory(TypedDict):
    """One remembered fact."""

    #: The fact's identifier. ``remember`` gives it one; ``forget`` takes it.
    id: str
    #: Who the fact is about.
    userId: str
    #: The fact itself, as one sentence.
    text: str
    #: Which kind of memory it is.
    kind: str
    #: When the fact was remembered, as an ISO date such as "2026-11-21".
    createdAt: str


class AgedOut(TypedDict):
    """A fact that matched but was aged out by a forgetting rule."""

    id: str
    text: str
    reason: str


class RecallResult(TypedDict):
    """What ``recall`` gives back."""

    #: The facts that matched, newest first.
    memories: list[Memory]
    #: Facts that matched but were aged out by a forgetting rule, with the
    #: reason. Empty when no rule applied.
    agedOut: list[AgedOut]


class ContextSource(TypedDict, total=False):
    """One thing the model could be told."""

    #: A short name, used in the drop reasons.
    id: str
    #: Where the text came from: "profile", "history", "retrieval", "tool",
    #: "document".
    origin: str
    #: The text itself.
    text: str
    #: How important this source is. Higher survives longer when the budget is
    #: tight. A source with the same priority is kept in the order it was given.
    priority: int
    #: True when the source must never be dropped, such as the user's question.
    required: bool


class PackPolicy(TypedDict, total=False):
    """How the packer should behave when the budget runs out."""

    #: What to drop first when the budget is exhausted.
    #: - "priority" (the default): the lowest priority goes first.
    #: - "given": the sources are tried in the order they were passed in.
    order: str
    #: How many tokens to leave free, so a reply still fits. The default is 0.
    reserve: int
    #: The task line of the system section. The default is
    #: "Answer using only the context below, and say when the context is not
    #: enough." The role line is fixed.
    system: str


class PackedItem(TypedDict):
    """One source that made it into the window."""

    id: str
    origin: str
    text: str
    tokens: int


class DroppedItem(TypedDict):
    """One source that did not make it into the window, and why."""

    id: str
    origin: str
    text: str
    tokens: int
    #: Why it was dropped: "budget" or "reserve".
    reason: str


class PackResult(TypedDict):
    """The result of packing context."""

    #: The sources that fit, in the order they were packed.
    packed: list[PackedItem]
    #: The sources that did not fit, each with a reason.
    dropped: list[DroppedItem]
    #: The total tokens of ``packed`` plus the system section's tokens.
    tokens: int
    #: The budget that was given, in tokens.
    budget: int
    #: The system section, built by the shared prompt builder.
    system: str


class Message(TypedDict):
    """One turn of a conversation."""

    role: str
    text: str


class CompactResult(TypedDict):
    """The result of compacting a conversation."""

    #: The messages that are kept, newest last. A summary comes first.
    messages: list[Message]
    #: The summary of the older turns, or None when nothing was summarised.
    summary: str | None
    #: The tokens of the kept messages plus the summary, counted with
    #: ``estimateTokens``.
    tokens: int
    #: How many older messages were dropped or summarised.
    dropped: int


class MemoryStore:
    """A store of facts about users.

    The starter keeps everything in memory. The solution writes to disk, so a
    fact remembered in one session is still there in the next.
    """

    def __init__(
        self,
        options: dict[str, Any] | None = None,
    ) -> None:
        """Set the store up.

        - ``path``: where to persist the facts. When it is absent the store
          keeps everything in memory and forgets it when the process ends.
        - ``now``: the clock, returning an ISO date such as "2026-11-21". The
          default is today's date.
        """
        self.options = options or {}

    def remember(self, userId: str, fact: str, kind: str) -> Memory:
        """Remember a fact about a user.

        - ``fact`` must be a nonblank string: else raise ``ValueError``.
        - ``kind`` must be "episodic", "semantic" or "procedural": else raise
          ``ValueError``.
        - The returned memory has a new ``id`` of the form ``mem-1``,
          ``mem-2``, ... in the order the facts were remembered, the given
          ``userId``, the trimmed ``fact`` as its ``text``, the ``kind``, and a
          ``createdAt`` of today's date (YYYY-MM-DD).
        - Remembering the same fact twice stores two memories.
        """
        raise NotImplementedError("Implement MemoryStore.remember")

    def recall(self, userId: str, query: str) -> RecallResult:
        """Recall the facts about a user that match a query.

        - The query and the fact are compared word by word: both are lowercased,
          every character that is not a letter or a digit is removed, and the
          memory matches when every word of the query is one of the memory's
          words, in any order.
        - An empty query recalls every memory for the user.
        - The memories come back newest first (a later ``createdAt`` first;
          ties broken by the order they were remembered, newest first).
        - No ageing rule applies yet; ``agedOut`` is always empty. Exercise
          11.2 adds one.
        """
        raise NotImplementedError("Implement MemoryStore.recall")

    def forget(self, userId: str, factId: str) -> bool:
        """Forget one fact.

        - Returns True when a memory with that id was removed.
        - Returns False when no memory has that id, or the memory belongs to a
          different user.
        - Forgetting a memory twice returns False the second time.
        """
        raise NotImplementedError("Implement MemoryStore.forget")

    def list(self, userId: str) -> list[Memory]:
        """List every memory for a user, newest first.

        The same order as ``recall`` with an empty query.
        """
        raise NotImplementedError("Implement MemoryStore.list")


def packContext(
    sources: list[ContextSource],
    budget: int,
    policy: PackPolicy | None = None,
) -> PackResult:
    """Fit context sources into a token budget.

    The arithmetic, which the checkpoint tests pin:

    - The system section is built with the shared prompt builder
      (``buildPrompt`` from ``shared.prompts.builder``), so its token count
      comes from the shared ``estimateTokens``.
    - Every source's own token count is ``estimateTokens(source["text"])``.
    - The window starts at the system section's token count.
    - The effective budget is ``budget - reserve``.
    - Sources are tried in descending priority; ties keep their given order.
      With ``order: "given"`` they are tried in the given order instead.
    - A source is packed when ``tokensUsed + source.tokens <= effectiveBudget``.
    - A source that does not fit is dropped with the reason "budget"; a source
      that would fit only by eating into the reserve is dropped with the reason
      "reserve".
    - ``result["tokens"]`` is the system section's tokens plus the packed
      items' tokens. ``result["budget"]`` is the budget that was given, not the
      effective one.

    The returned ``packed`` list holds the sources in the order they were
    packed.
    """
    raise NotImplementedError("Implement packContext")


def compact(messages: list[Message], budget: int) -> CompactResult:
    """Compact a conversation so it fits a budget.

    - The most recent messages are kept verbatim until the budget runs out.
    - The older messages are replaced by one summary message: a ``user``
      message whose text is ``Earlier conversation: `` followed by the first
      three words of each summarised message, separated by "; ".
    - The summary comes first, then the kept messages.
    - When everything fits, ``summary`` is None and the messages are returned
      unchanged.
    - The summary is only kept when it is cheaper than the messages it replaces
      and when the budget can carry it. Otherwise the older messages are
      dropped and the summary is None. ``result["dropped"]`` counts the older
      messages that were summarised or dropped.
    - ``result["tokens"]`` is ``estimateTokens`` of the kept messages' text
      joined by newlines, plus the summary when there is one.
    """
    raise NotImplementedError("Implement compact")
