"""Chapter 25: check a vision model's extraction against the page it came from.

    python examples/25/grounding.py

EXAMPLE data, written for this book: a Kestrel supplier invoice scanned at
150 dpi (1240x1754 px), the words an OCR engine found on it with their pixel
boxes, and the JSON a vision model might return for it, with boxes in Gemini's
box_2d convention ([ymin, xmin, ymax, xmax], 0 to 1000). No image is read and
no model is called; the checks are what you run on a real reply.
"""

from __future__ import annotations

import json
import re
from typing import TypedDict

Box = list[int]  # ymin, xmin, ymax, xmax


class Extracted(TypedDict):
    field: str
    value: str
    box_2d: Box


# region fixture
PAGE: dict[str, int] = {"width": 1240, "height": 1754}

# OCR words: text and pixel box [left, top, right, bottom].
OCR = [
    ("Invoice", 868, 140, 980, 172), ("KS-2026-0412", 990, 140, 1180, 172),
    ("Northwind", 80, 140, 230, 176), ("Hosting", 238, 140, 352, 176), ("Ltd", 360, 140, 410, 176),
    ("Due", 868, 196, 920, 224), ("2027-01-15", 930, 196, 1090, 224),
    ("Compute", 80, 620, 210, 650), ("hours", 218, 620, 300, 650), ("912.00", 1040, 620, 1160, 650),
    ("Storage", 80, 670, 200, 700), ("158.40", 1040, 670, 1160, 700),
    ("Subtotal", 820, 1180, 960, 1212), ("1,070.40", 1020, 1180, 1160, 1212),
    ("VAT", 820, 1230, 880, 1262), ("20%", 888, 1230, 940, 1262), ("214.08", 1040, 1230, 1160, 1262),
    ("Total", 820, 1290, 900, 1326), ("EUR", 930, 1290, 1000, 1326), ("1,284.48", 1010, 1290, 1160, 1326),
]

# What the model said. Two of these fields have a problem; the checks find them.
EXTRACTION: list[Extracted] = [
    {"field": "invoice_number", "value": "KS-2026-0412", "box_2d": [79, 797, 98, 952]},
    {"field": "vendor", "value": "Northwind Hosting Ltd", "box_2d": [79, 64, 101, 331]},
    {"field": "due_date", "value": "2027-01-15", "box_2d": [111, 748, 128, 879]},
    {"field": "total", "value": "1,070.40", "box_2d": [672, 661, 692, 936]},
    {"field": "vat", "value": "214.08", "box_2d": [700, 838, 1040, 936]},
]
LINE_ITEMS = ["Compute", "Storage"]  # the first word of each line
# endregion fixture


# region checks
def to_pixels(box: Box, page: dict[str, int] = PAGE) -> Box:
    """box_2d to pixels: divide by 1000, scale y by the height and x by the width."""
    sizes = [page["height"], page["width"], page["height"], page["width"]]
    # floor(x + 0.5) rounds halves up, as Math.round does in the TypeScript track.
    return [int(v / 1000 * size + 0.5) for v, size in zip(box, sizes)]


def box_problem(box: Box) -> str | None:
    ymin, xmin, ymax, xmax = box
    if any(v < 0 or v > 1000 for v in box):
        return "outside 0-1000"
    if ymin >= ymax or xmin >= xmax:
        return "empty or inverted"
    return None


def words_in(box: Box) -> list[str]:
    """The OCR words whose centre falls inside a pixel box, in reading order."""
    top, left, bottom, right = box
    return [text for text, l, t, r, b in OCR
            if left <= (l + r) / 2 <= right and top <= (t + b) / 2 <= bottom]


def amount_for(label: str) -> str:
    """The amount printed on the line that has this label: the line's last OCR word."""
    top, bottom = next((t, b) for text, _, t, _, b in OCR if text == label)
    return [text for text, _, t, _, b in OCR if top <= (t + b) / 2 <= bottom][-1]


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9.]", "", s.lower())


def money(s: str) -> int:
    return int(float(s.replace(",", "")) * 100 + 0.5)  # integer cents


def eur(cents: int) -> str:
    return f"{cents / 100:.2f}"
# endregion checks


# region main
def main() -> None:
    print(f"page {PAGE['width']}x{PAGE['height']} px; {len(OCR)} OCR words; {len(EXTRACTION)} extracted fields\n")
    review: list[str] = []
    for item in EXTRACTION:
        field, value, box = item["field"], item["value"], item["box_2d"]
        problem = box_problem(box)
        if problem:
            print(f"{field.ljust(15)} box {json.dumps(box, separators=(',', ':'))}: {problem} -> review")
            review.append(field)
            continue
        px = to_pixels(box)
        seen = " ".join(words_in(px))
        grounded = norm(value) in norm(seen)
        verdict = "grounded" if grounded else "NOT grounded, review"
        print(f"{field.ljust(15)} px {json.dumps(px, separators=(',', ':'))} OCR \"{seen}\" claims \"{value}\" -> {verdict}")
        if not grounded:
            review.append(field)

    print("\narithmetic, from the OCR words, not from the model:")
    lines = sum(money(amount_for(v)) for v in LINE_ITEMS)
    subtotal, vat, printed = (money(amount_for(v)) for v in ("Subtotal", "VAT", "Total"))
    print(f"line items {eur(lines)} = subtotal {eur(subtotal)}: {str(lines == subtotal).lower()}")
    print(f"subtotal + VAT {eur(subtotal + vat)} = printed total {eur(printed)}: {str(subtotal + vat == printed).lower()}")
    claimed = money(next(f["value"] for f in EXTRACTION if f["field"] == "total"))
    print(f"model's total {eur(claimed)} = printed total: {str(claimed == printed).lower()}")
    # Grounded is not the same as right: the box held a real number, the wrong one.
    if claimed != printed:
        review.append("total")

    print(f"\nauto-accept {len(EXTRACTION) - len(review)} fields; send to a person: {', '.join(review)}")
# endregion main


if __name__ == "__main__":
    main()
