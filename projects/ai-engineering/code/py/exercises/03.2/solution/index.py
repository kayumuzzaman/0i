import re
from typing import Literal, TypedDict


class Finding(TypedDict):
    kind: Literal["api-key", "github-token"]
    start: int
    end: int
    preview: str


PATTERNS: list[tuple[Literal["api-key", "github-token"], re.Pattern[str]]] = [
    ("api-key", re.compile(r"(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}")),
    ("github-token", re.compile(r"(?<![A-Za-z0-9_])ghp_[A-Za-z0-9]{30,}")),
]


def find_secrets(text: str) -> list[Finding]:
    """Flag secrets in text an agent produced (a diff, a log, a chat reply).

    Rules (the tests check exactly these):
    - "api-key": `sk-` followed by at least 20 characters from A-Z, a-z, 0-9,
      `_` and `-`. The match takes the whole run of those characters.
    - "github-token": `ghp_` followed by at least 30 characters from A-Z, a-z
      and 0-9. The match takes the whole run.
    - A match counts only at the start of the text or after a character that
      could not be part of it (for api-key, not A-Z a-z 0-9 _ -; for
      github-token, not A-Z a-z 0-9 _). So "desk-...", "my-sk-..." and "sk-learn" are prose.
    - start and end are string indexes with text[start:end] equal to the match;
      findings are sorted by start.
    - preview is the first 6 characters of the match followed by "…", so a
      report never repeats the secret.
    Lengths are this book's heuristic, not a vendor specification.
    """
    found: list[Finding] = [
        {"kind": kind, "start": m.start(), "end": m.end(), "preview": m[0][:6] + "…"}
        for kind, pattern in PATTERNS
        for m in pattern.finditer(text)
    ]
    return sorted(found, key=lambda f: f["start"])
