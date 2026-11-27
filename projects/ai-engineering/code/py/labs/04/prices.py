"""List prices in US dollars per million tokens, pinned in this one place.

Each row mirrors a dated `ch4-` entry in data/facts.json, and a lab test checks that they
agree. Prices change: re-check the source before you rely on them.
"""

from typing import TypedDict


class ListedPrice(TypedDict):
    label: str
    fact: str
    checked: str
    input_per_mtok: float
    output_per_mtok: float


PRICES: list[ListedPrice] = [
    {
        "label": "Claude Sonnet 5.5",
        "fact": "ch4-price-claude-sonnet-5-5",
        "checked": "2026-11-18",
        "input_per_mtok": 2,
        "output_per_mtok": 10,
    },
    {
        "label": "gpt-6.2-sol (short context)",
        "fact": "ch4-price-gpt-6-2-sol",
        "checked": "2026-11-18",
        "input_per_mtok": 2,
        "output_per_mtok": 10,
    },
    {
        "label": "Claude Haiku 5.5 (prompts up to 100k)",
        "fact": "ch4-price-claude-haiku-5-5",
        "checked": "2026-11-18",
        "input_per_mtok": 0.1,
        "output_per_mtok": 0.5,
    },
]
