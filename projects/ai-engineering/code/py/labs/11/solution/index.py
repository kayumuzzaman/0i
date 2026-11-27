"""Lab 11 · context engineering and memory — the reference solution.

The three pieces:

1. ``MemoryStore`` — remembers facts about a user across sessions, recalls the
   ones that match a query, and forgets one on request. The solution writes the
   facts to a JSON file, so a fact remembered in one session is still there in
   the next: that is the on-device memory of the chapter.
2. ``packContext`` — fits a set of context sources into a token budget, and
   says what it dropped and why.
3. ``compact`` — summarises older turns and keeps the recent ones verbatim.

The token count is the shared one from ``code/py/shared/prompts/builder.py``:
``estimateTokens(text) = ceil(utf8 bytes / 4)``. There is no second counter
anywhere in this file. The TypeScript twin lives in
``code/ts/labs/11/solution/index.ts`` and the two agree name for name and
value for value.
"""

from __future__ import annotations

import json
import math
import os
from datetime import date
from typing import Any, Literal, TypedDict, cast

from shared.prompts.builder import buildPrompt, estimateTokens

#: The kinds of memory a fact can have.
MemoryKind = Literal["episodic", "semantic", "procedural"]

#: The three kinds, in the order the chapter lists them.
MEMORY_KINDS: tuple[str, ...] = ("episodic", "semantic", "procedural")


class Memory(TypedDict):
    """One remembered fact."""

    id: str
    userId: str
    text: str
    kind: str
    createdAt: str


class AgedOut(TypedDict):
    """A fact that matched but was aged out by a forgetting rule."""

    id: str
    text: str
    reason: str


class RecallResult(TypedDict):
    """What ``recall`` gives back."""

    memories: list[Memory]
    agedOut: list[AgedOut]


class ContextSource(TypedDict, total=False):
    """One thing the model could be told.

    ``required`` is true when the source must never be dropped, such as the
    user's question. The packer cannot keep a required source that does not
    fit: the budget is a promise. So a required source that does not fit is
    **reported** in ``dropped`` with the reason ``"required"``, and never
    dropped silently like an ordinary source. The caller learns that the
    window was too small for something that mattered.
    """

    id: str
    origin: str
    text: str
    priority: int
    required: bool


class PackPolicy(TypedDict, total=False):
    """How the packer should behave when the budget runs out.

    ``reserve`` is a number of tokens; ``int`` is a ``float`` in Python's
    numeric tower, so both spellings are accepted.
    """

    order: str
    reserve: float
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
    reason: DropReason


#: Why a source did not make it into the window.
#:
#: - ``"budget"``: it did not fit the budget.
#: - ``"reserve"``: it would have fitted the budget, but not the budget minus
#:   the reserve.
#: - ``"required"``: it was marked ``required``, and the window was too small
#:   for it. The packer cannot keep a required source that does not fit, so it
#:   reports it instead of dropping it silently.
DropReason = Literal["budget", "reserve", "required"]


class PackResult(TypedDict):
    """The result of packing context.

    ``budget`` is the budget that was given, in tokens; ``int`` is a ``float``
    in Python's numeric tower, so both spellings are accepted.
    """

    packed: list[PackedItem]
    dropped: list[DroppedItem]
    tokens: int
    budget: float
    system: str


class Message(TypedDict):
    """One turn of a conversation."""

    role: str
    text: str


class CompactResult(TypedDict):
    """The result of compacting a conversation."""

    messages: list[Message]
    summary: str | None
    tokens: int
    dropped: int


#: The role line every system section carries.
SYSTEM_ROLE = "You are a careful assistant."

#: The task line a system section carries when the policy does not give one.
DEFAULT_SYSTEM_TASK = (
    "Answer using only the context below, and say when the context is not enough."
)


def today() -> str:
    """Today's date as ``YYYY-MM-DD``, from the system clock."""
    return date.today().isoformat()


def _words(text: object) -> list[str]:
    """The words of a text: lowercased, without the characters that are not
    letters or digits.

    The parameter is typed ``object`` because the helper defends itself at
    runtime: a caller that passes something that is not a string gets no
    words, not a crash.
    """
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


class MemoryStore:
    """A store of facts about users.

    The facts live in one JSON file when a path is given, so a fact remembered
    in one session is still there in the next. That file is the smallest
    possible version of the "on-device memory" the chapter talks about: the
    application owns the storage, and the model only ever sees the facts the
    application chooses to put in front of it.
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
        self.path: str | None = self.options.get("path")
        self.now = self.options.get("now") or today
        self.memories: list[Memory] = []
        self.counter = 0
        if self.path:
            self._load()

    def _load(self) -> None:
        """Read the facts back from the file, when there is one."""
        if not self.path:
            return
        try:
            with open(self.path, "r", encoding="utf-8") as handle:
                raw = handle.read()
        except FileNotFoundError:
            return  # no file yet: an empty store
        try:
            loaded: Any = json.loads(raw)
        except json.JSONDecodeError as error:
            raise ValueError(
                f"memory store at {self.path} is not valid JSON"
            ) from error
        if not isinstance(loaded, dict):
            raise TypeError(f"memory store at {self.path} has no memories")
        parsed = cast("dict[str, Any]", loaded)
        memories = parsed.get("memories")
        if not isinstance(memories, list):
            raise TypeError(f"memory store at {self.path} has no memories")
        self.memories = [
            cast("Memory", dict(memory))
            for memory in cast("list[dict[str, Any]]", memories)
        ]
        counter = parsed.get("counter")
        self.counter = (
            counter
            if isinstance(counter, int) and not isinstance(counter, bool)
            else len(self.memories)
        )

    def _save(self) -> None:
        """Write the facts to the file, when there is one."""
        if not self.path:
            return
        folder = os.path.dirname(os.path.abspath(self.path))
        if folder:
            os.makedirs(folder, exist_ok=True)
        payload = {"memories": self.memories, "counter": self.counter}
        with open(self.path, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, ensure_ascii=False)
            handle.write("\n")

    def remember(self, userId: str, fact: object, kind: str) -> Memory:
        """Remember a fact about a user.

        The id is ``mem-1``, ``mem-2``, ... in the order the facts were
        remembered, so the lab's recorded run prints the same ids every time.

        The fact is typed ``object`` because the store checks it at runtime: a
        fact that is not a string, or a blank one, is refused.
        """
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
            "createdAt": self.now(),
        }
        self.memories.append(memory)
        self._save()
        return cast("Memory", dict(memory))

    def recall(self, userId: str, query: str) -> RecallResult:
        """Recall the facts about a user that match a query.

        The query and the fact are compared word by word: both are lowercased,
        every character that is not a letter or a digit is removed, and the fact
        matches when every word of the query is one of the fact's words. An
        empty query matches everything.
        """
        wanted = _words(query)
        matching = [
            memory
            for memory in self.memories
            if memory["userId"] == userId
            and all(word in _words(memory["text"]) for word in wanted)
        ]
        return {"memories": self._sorted(matching), "agedOut": []}

    def forget(self, userId: str, factId: str) -> bool:
        """Forget one fact. Returns True when a memory was removed."""
        for index, memory in enumerate(self.memories):
            if memory["id"] == factId and memory["userId"] == userId:
                del self.memories[index]
                self._save()
                return True
        return False

    def list(self, userId: str) -> list[Memory]:
        """List every memory for a user, newest first."""
        return self._sorted(
            [memory for memory in self.memories if memory["userId"] == userId]
        )

    def _sorted(self, memories: list[Memory]) -> list[Memory]:
        """The memories, newest first: a later date first, and within one date
        the later one remembered first."""
        indexed = list(enumerate(memories))
        indexed.sort(
            key=lambda pair: (
                _negated_date(pair[1]["createdAt"]),
                -pair[0],
            )
        )
        return [cast("Memory", dict(memory)) for _, memory in indexed]


def _negated_date(iso_date: str) -> tuple[int, int, int]:
    """A date as a tuple that sorts backwards, so "newest first" is "smallest
    first"."""
    parts = iso_date.split("-")
    try:
        year, month, day = (int(part) for part in parts[:3])
    except ValueError:
        return (0, 0, 0)
    return (-year, -month, -day)


def packContext(
    sources: object,
    budget: object,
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
    - A source marked ``required`` that does not fit is reported with the
      reason "required": the packer cannot keep it without breaking the
      budget, so the caller is told that something that mattered did not make
      it in.
    - ``result["tokens"]`` is the system section's tokens plus the packed items'
      tokens. ``result["budget"]`` is the budget that was given, not the
      effective one.

    The sources and the budget are typed ``object`` because the packer checks
    them at runtime: a caller that passes the wrong kind of value gets a
    clear error, not a crash halfway through the loop.
    """
    policy = policy or {}
    if not isinstance(sources, list):
        raise TypeError("packContext needs a list of sources")
    if isinstance(budget, bool) or not isinstance(budget, (int, float)):
        raise TypeError("the budget must be a nonnegative number of tokens")
    if not math.isfinite(budget) or budget < 0:
        raise ValueError("the budget must be a nonnegative number of tokens")
    reserve: object = policy.get("reserve", 0)
    if isinstance(reserve, bool) or not isinstance(reserve, (int, float)):
        raise TypeError("the reserve must be a nonnegative number of tokens")
    if not math.isfinite(reserve) or reserve < 0:
        raise ValueError("the reserve must be a nonnegative number of tokens")
    effective_budget = budget - reserve

    system_parts = {
        "role": SYSTEM_ROLE,
        "task": policy.get("system") or DEFAULT_SYSTEM_TASK,
    }
    system = buildPrompt(system_parts)
    system_text = system["text"]
    system_tokens = system["tokens"]

    packed: list[PackedItem] = []
    dropped: list[DroppedItem] = []
    used = system_tokens

    for source in _order_sources(cast("list[ContextSource]", sources), policy.get("order", "priority")):
        text = source.get("text", "")
        tokens = estimateTokens(text)
        item: PackedItem = {
            "id": source.get("id", ""),
            "origin": source.get("origin", ""),
            "text": text,
            "tokens": tokens,
        }
        if used + tokens <= effective_budget:
            packed.append(item)
            used += tokens
            continue
        # A required source is reported too: the packer cannot keep it, but the
        # caller has to know that the window was too small for it. It gets its
        # own reason, so a required drop is never mistaken for an ordinary one.
        reason: DropReason = (
            "required"
            if source.get("required", False)
            else (
                "reserve"
                if used + tokens <= budget and effective_budget < budget
                else "budget"
            )
        )
        dropped.append({**item, "reason": reason})

    return {
        "packed": packed,
        "dropped": dropped,
        "tokens": used,
        "budget": budget,
        "system": system_text,
    }


def _order_sources(
    sources: list[ContextSource], order: str
) -> list[ContextSource]:
    """The sources in the order the packer tries them."""
    indexed = list(enumerate(sources))
    if order == "given":
        indexed.sort(key=lambda pair: pair[0])
    else:
        indexed.sort(
            key=lambda pair: (-int(pair[1].get("priority", 0)), pair[0])
        )
    return [source for _, source in indexed]


def compact(messages: object, budget: object) -> CompactResult:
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
      dropped and the summary is None.

    The messages and the budget are typed ``object`` because the helper checks
    them at runtime: a caller that passes the wrong kind of value gets a clear
    error, not a crash.
    """
    if not isinstance(messages, list):
        raise TypeError("compact needs a list of messages")
    if isinstance(budget, bool) or not isinstance(budget, (int, float)):
        raise TypeError("the budget must be a nonnegative number of tokens")
    if not math.isfinite(budget) or budget < 0:
        raise ValueError("the budget must be a nonnegative number of tokens")
    turns = cast("list[Message]", messages)
    costs = [estimateTokens(message.get("text", "")) for message in turns]
    total = sum(costs)
    if total <= budget:
        return {
            "messages": [cast("Message", dict(message)) for message in turns],
            "summary": None,
            "tokens": total,
            "dropped": 0,
        }

    # Keep the longest suffix of messages that fits.
    used = 0
    first_kept = len(turns)
    for index in range(len(turns) - 1, -1, -1):
        cost = costs[index]
        if used + cost > budget:
            break
        used += cost
        first_kept = index
    kept = [cast("Message", dict(message)) for message in turns[first_kept:]]
    older = list(turns[:first_kept])
    if not older:
        return {
            "messages": kept,
            "summary": None,
            "tokens": used,
            "dropped": 0,
        }

    older_tokens = sum(costs[:first_kept])
    summary_text = _build_summary(older)
    summary_tokens = estimateTokens(summary_text)
    if summary_tokens >= older_tokens or used + summary_tokens > budget:
        # The summary would cost more than the turns it replaces, or the budget
        # cannot carry it: the older turns go.
        return {
            "messages": kept,
            "summary": None,
            "tokens": used,
            "dropped": len(older),
        }
    summary_message: Message = {"role": "user", "text": summary_text}
    result_messages: list[Message] = [summary_message, *kept]
    return {
        "messages": result_messages,
        "summary": summary_text,
        "tokens": estimateTokens(
            "\n".join(message.get("text", "") for message in result_messages)
        ),
        "dropped": len(older),
    }


def _build_summary(older: list[Message]) -> str:
    """The summary line for a set of older messages: their first words."""
    topics: list[str] = []
    for message in older[:12]:
        topic = " ".join(_words(message.get("text", ""))[:3])
        if topic:
            topics.append(topic)
    if not topics:
        return "Earlier conversation"
    return f"Earlier conversation: {'; '.join(topics)}"


# PEP 8 spellings, for readers who expect them. The plan's spellings above are
# the canonical names; these are the same functions under their snake_case names.
pack_context = packContext
