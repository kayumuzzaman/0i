"""What a cached prefix saves, at Claude Sonnet 5.5's documented rates (US dollars per
million input tokens, checked 19 Nov 2026): base 2.00, 5-minute write 1.25 x base,
read 0.05 x base. Token counts are EXAMPLE values; output tokens are left out.
"""

from typing import TypedDict

BASE = 2.0
WRITE = 1.25 * BASE
READ = 0.05 * BASE


# region cost
class Usage(TypedDict):
    read: int
    written: int
    uncached: int


def input_cost(usage: Usage) -> float:
    return (usage["read"] * READ + usage["written"] * WRITE + usage["uncached"] * BASE) / 1_000_000


# endregion cost

prefix = 8500  # tools, system prompt, a document and earlier turns
question = 60  # the new question, after the last cache breakpoint
rows: list[tuple[str, Usage]] = [
    ("no caching", {"read": 0, "written": 0, "uncached": prefix + question}),
    ("first request (write)", {"read": 0, "written": prefix, "uncached": question}),
    ("next request (hit)", {"read": prefix, "written": 0, "uncached": question}),
]
for label, usage in rows:
    per1000 = f"{input_cost(usage) * 1000:.2f}"
    print(
        f"{label:<22} read {usage['read']:>4}  written {usage['written']:>4}  "
        f"uncached {usage['uncached']:>4}  ${per1000} per 1,000 requests"
    )
