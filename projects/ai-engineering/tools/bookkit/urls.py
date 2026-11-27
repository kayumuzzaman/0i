"""Relative-URL helpers: the site must work from disk and from a sub-path."""

from __future__ import annotations

import re

_URL_ATTR_RE = re.compile(r'\b(?:href|src)="(/(?!/)[^"]*)"')

# The projects published as siblings of the AI book in public/. The switcher
# links to them relatively (so it works from the built site and from disk), and
# the book's own link checker allows escapes into exactly these four folders.
SIBLING_PROJECTS = frozenset({
    "system-design",
    "authentication-and-security",
    "sql-and-nosql",
    "url-to-pixels",
})


def rel_prefix(page_path: str) -> str:
    return "../" * page_path.count("/")


def find_root_absolute(html: str) -> list[str]:
    return _URL_ATTR_RE.findall(html)
