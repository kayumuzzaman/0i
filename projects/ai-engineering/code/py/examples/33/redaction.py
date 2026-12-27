"""Chapter 33: redact personal data before it is logged, embedded or sent to a provider.

Patterns find what has a shape (keys, emails, card numbers, SSNs, phone numbers);
checksums and rules throw out look-alikes; an HMAC turns each value into a stable
pseudonym; and a small labelled set measures what the patterns miss. Runs offline
and prints the same lines as redaction.ts.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass


# region detect
@dataclass(frozen=True)
class Finding:
    type: str
    value: str


def luhn_valid(digits: str) -> bool:
    """Luhn checksum: card numbers pass it, most other 13-19 digit numbers do not."""
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return len(digits) >= 13 and total % 10 == 0


def ssn_valid(ssn: str) -> bool:
    """US SSN rules: area 000, 666 and 900-999, group 00 and serial 0000 are never issued."""
    area, group, serial = ssn.split("-")
    return (
        area not in ("000", "666")
        and area[0] != "9"
        and group != "00"
        and serial != "0000"
    )


# Order matters: keys and cards are replaced before the phone pattern can see their digits.
PATTERNS: list[tuple[str, re.Pattern[str], Callable[[str], bool]]] = [
    (
        "API_KEY",
        re.compile(
            r"\b(?:sk-(?:live|test|proj)-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{36}|AKIA[0-9A-Z]{16})\b"
        ),
        lambda v: True,
    ),
    (
        "EMAIL",
        re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
        lambda v: True,
    ),
    (
        "CARD",
        re.compile(r"\b\d(?:[ -]?\d){12,18}\b"),
        lambda v: luhn_valid(re.sub(r"[ -]", "", v)),
    ),
    ("SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), ssn_valid),
    (
        "PHONE",
        re.compile(r"(?:\+\d{1,3}[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b"),
        lambda v: True,
    ),
]


def detect(
    text: str, tag: Callable[[Finding], str] = lambda f: f"<{f.type}>"
) -> tuple[str, list[Finding]]:
    findings: list[Finding] = []
    out = text
    for kind, pattern, valid in PATTERNS:

        def replace(
            m: re.Match[str], kind: str = kind, valid: Callable[[str], bool] = valid
        ) -> str:
            value = m.group(0)
            if not valid(value):
                return value
            f = Finding(kind, value)
            findings.append(f)
            return tag(f)

        out = pattern.sub(replace, out)
    return out, findings


# endregion detect


# region pseudonymise
def pseudonym(key: str, f: Finding) -> str:
    """A stable pseudonym: the same value and key always give the same tag; the value is not stored."""
    mac = hmac.new(
        key.encode(), f"{f.type}:{f.value.lower()}".encode(), hashlib.sha256
    ).hexdigest()
    return f"<{f.type}_{mac[:6]}>"


# endregion pseudonymise


# region measure
LABELLED: list[tuple[str, list[Finding]]] = [
    (
        "Hi, I'm Priya Natarajan, priya.n@acme.example, card 4111 1111 1111 1111.",
        [
            Finding("NAME", "Priya Natarajan"),
            Finding("EMAIL", "priya.n@acme.example"),
            Finding("CARD", "4111 1111 1111 1111"),
        ],
    ),
    (
        "Call me on 415-555-0132 about order 4000123412341234.",
        [Finding("PHONE", "415-555-0132")],
    ),
    (
        "My SSN is 219-09-9999, ship to 14 Harbour Road, Leith.",
        [Finding("SSN", "219-09-9999"), Finding("ADDRESS", "14 Harbour Road, Leith")],
    ),
    (
        "Tom Okafor here (tom@okafor.example); test key sk-test-abcdefghijklmnop1234.",
        [
            Finding("NAME", "Tom Okafor"),
            Finding("EMAIL", "tom@okafor.example"),
            Finding("API_KEY", "sk-test-abcdefghijklmnop1234"),
        ],
    ),
    (
        "Invoice ref 555-010-2000 is wrong. Ask Mei Chen at 9 Elm Street.",
        [Finding("NAME", "Mei Chen"), Finding("ADDRESS", "9 Elm Street")],
    ),
]


def measure() -> list[str]:
    types = ["API_KEY", "EMAIL", "CARD", "SSN", "PHONE", "NAME", "ADDRESS"]
    stats = {t: {"tp": 0, "fp": 0, "fn": 0} for t in types}
    for text, expected in LABELLED:
        _, found = detect(text)
        want, got = set(expected), set(found)
        for f in found:
            stats[f.type]["tp" if f in want else "fp"] += 1
        for f in expected:
            if f not in got:
                stats[f.type]["fn"] += 1

    def fmt(n: int, d: int) -> str:
        return "  -  " if d == 0 else f"{n / d:5.2f}"

    lines: list[str] = []
    for t in types:
        s = stats[t]
        lines.append(
            f"{t:<8} found {s['tp']} of {s['tp'] + s['fn']}, false alarms {s['fp']}  "
            f"precision {fmt(s['tp'], s['tp'] + s['fp'])}  recall {fmt(s['tp'], s['tp'] + s['fn'])}"
        )
    return lines


# endregion measure


def detect_demo() -> list[str]:
    text = (
        "From dana@acme.example: card 4111 1111 1111 1111 (order 4000 1234 1234 1235), "
        "SSN 219-09-9999 not 000-12-3456, phone +1 415-555-0132, key sk-live-99384719283746192837."
    )
    redacted, findings = detect(text)
    return [
        f"raw:      {text}",
        f"redacted: {redacted}",
        f"findings: {', '.join(f.type for f in findings)}",
    ]


def pseudonym_demo() -> list[str]:
    key = "kestrel-log-key-2026-12"  # a real key lives in a secret store and is rotated
    a, _ = detect(
        "dana@acme.example says the export failed.", lambda f: pseudonym(key, f)
    )
    b, _ = detect(
        "Follow-up from DANA@acme.example: still failing.", lambda f: pseudonym(key, f)
    )
    c, _ = detect(
        "dana@acme.example says the export failed.", lambda f: pseudonym("next-key", f)
    )
    return [
        f"ticket 1:          {a}",
        f"ticket 2:          {b}",
        f"after key rotation: {c}",
    ]


SECTIONS = {
    "detect": ("Detect and redact, with checksums", detect_demo),
    "pseudonymise": ("Stable pseudonyms instead of blanks", pseudonym_demo),
    "measure": ("What the patterns miss, measured on 5 labelled messages", measure),
}


if __name__ == "__main__":
    wanted = sys.argv[1:2] or list(SECTIONS)
    for i, key in enumerate(wanted):
        title, demo = SECTIONS[key]
        print(f"{chr(10) if i else ''}== {title} ==")
        for line in demo():
            print(line)
