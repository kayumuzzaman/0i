"""Chapter 34: the two caches. An answer cache keyed so it cannot leak across access
rights, and a simulation of a provider's prefix cache that shows why the order of the
prompt decides the bill. The simulated cache follows the documented rules (an exact
prefix match, a 5-minute lifetime refreshed on each hit); it is not the provider's
code. Prices come from cost.py. Prints the same lines as caching.ts.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_spec = importlib.util.spec_from_file_location(
    "chapter34_cost", Path(__file__).with_name("cost.py")
)
assert _spec is not None and _spec.loader is not None
cost = importlib.util.module_from_spec(_spec)
sys.modules["chapter34_cost"] = cost
_spec.loader.exec_module(cost)


# region key
def answer_cache_key(
    text: str, tenant: str, groups: list[str], model: str, prompt_version: str
) -> str:
    """Everything that changes the right answer goes into the key; nothing else does."""
    normalised = re.sub(r"\s+", " ", text.strip().lower())
    # The list itself: joined, ["a", "b"] and ["a,b"] would be one key.
    parts = [normalised, tenant, sorted(groups), model, prompt_version]
    return hashlib.sha256(
        json.dumps(parts, separators=(",", ":")).encode()
    ).hexdigest()[:16]


# endregion key


# region prefix
@dataclass(frozen=True)
class Block:
    text: str
    tokens: int


Layout = Callable[[int], tuple[list[Block], list[Block]]]


def simulate(layout: Layout, gap_s: int, n: int) -> tuple[int, float]:
    """Simulated prefix cache: a hit needs the exact same blocks up to the breakpoint, used within 300 s."""
    cache: dict[str, int] = {}  # prefix hash -> expiry time in seconds
    hits = 0
    dollars = 0.0
    for i in range(n):
        now = i * gap_s
        prefix, rest = layout(now)
        key = hashlib.sha256("\u0000".join(b.text for b in prefix).encode()).hexdigest()
        hit = cache.get(key, -1) >= now
        cache[key] = now + 300  # a write, or a hit refreshing the lifetime
        hits += hit
        usage = cost.Usage(
            sum(b.tokens for b in prefix), sum(b.tokens for b in rest), 350
        )
        dollars += cost.request_cost(
            usage, cost.PRICES["sonnet"], "hit" if hit else "write"
        )
    return hits, dollars


SYSTEM = Block("You are Lore, Kestrel's support copilot. ...", 3_000)
TOOLS = Block("[tool schemas]", 2_000)


def question(t: int) -> list[Block]:
    return [
        Block(f"Current time: {t}", 20),
        Block("retrieved chunks and the question", 1_480),
    ]


def layout_a(t: int) -> tuple[list[Block], list[Block]]:
    """The timestamp opens the system text, inside the cached prefix. Tools go before both."""
    q = question(t)
    return [TOOLS, q[0], SYSTEM], [q[1]]


def layout_b(t: int) -> tuple[list[Block], list[Block]]:
    """The timestamp after the breakpoint."""
    return [TOOLS, SYSTEM], question(t)


# endregion prefix


def key_demo() -> list[str]:
    base: dict[str, Any] = {
        "text": "What is the Q4 bonus pool?",
        "tenant": "kestrel",
        "groups": ["staff", "hr"],
        "model": "claude-sonnet-5-6",
        "prompt_version": "v12",
    }

    def key(**changes: Any) -> str:
        return answer_cache_key(**{**base, **changes})

    return [
        f"HR user:                    {key()}",
        (
            f"same groups, other order:   "
            f"{key(groups=['hr', 'staff'], text='  what is the Q4  bonus pool? ')}"
        ),
        f"staff without HR:           {key(groups=['staff'])}",
        f"other tenant:               {key(tenant='acme')}",
        f"after a prompt change:      {key(prompt_version='v13')}",
    ]


def prefix_demo() -> list[str]:
    n = 20
    rows = [
        ("A: timestamp first, a request a minute", simulate(layout_a, 60, n)),
        ("B: static first, a request a minute", simulate(layout_b, 60, n)),
        ("B: static first, a request every 400 s", simulate(layout_b, 400, n)),
    ]
    none = (
        cost.request_cost(cost.Usage(5_000, 1_500, 350), cost.PRICES["sonnet"], "none")
        * n
    )
    out = [
        f"{label:<40} hits {hits:>2}/{n}  ${dollars:.4f}"
        for label, (hits, dollars) in rows
    ]
    out.append(f"{'no caching at all':<40}          ${none:.4f}")
    return out


SECTIONS = {
    "key": ("An answer-cache key that cannot leak", key_demo),
    "prefix": (
        "Prompt order and the provider's prefix cache, 20 Sonnet requests",
        prefix_demo,
    ),
}

if __name__ == "__main__":
    wanted = sys.argv[1:2] or list(SECTIONS)
    for i, k in enumerate(wanted):
        title, demo = SECTIONS[k]
        print(f"{chr(10) if i else ''}== {title} ==")
        for line in demo():
            print(line)
