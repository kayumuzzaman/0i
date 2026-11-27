"""Named sync regions: `<!-- sync:NAME key="v" -->body<!-- /sync:NAME -->`."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass

OPEN_RE = re.compile(r'<!-- sync:([a-z][a-z0-9-]*)((?:\s+[a-z-]+="[^"]*")*)\s*-->')
CLOSE_RE = re.compile(r"<!-- /sync:([a-z][a-z0-9-]*) -->")
_MARKER_RE = re.compile(f"{OPEN_RE.pattern}|{CLOSE_RE.pattern}")
_ATTR_RE = re.compile(r'([a-z-]+)="([^"]*)"')


@dataclass(frozen=True)
class Region:
    name: str
    attrs: dict[str, str]
    start: int  # body only, markers excluded
    end: int
    body: str


class RegionError(Exception):
    def __init__(self, file: str, message: str):
        super().__init__(f"{file}: {message}")
        self.file = file
        self.message = message


class RenderError(Exception):
    """Raised by a renderer; `sync_site` reports it as a Problem with this code."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def parse_regions(html: str, file: str) -> list[Region]:
    regions: list[Region] = []
    open_m: re.Match[str] | None = None
    for m in _MARKER_RE.finditer(html):
        if m.group(1) is not None:  # open marker
            if open_m is not None:
                raise RegionError(
                    file, f"region '{m.group(1)}' opens inside region '{open_m.group(1)}' (regions never nest)")
            open_m = m
            continue
        name = m.group(3)
        if open_m is None:
            raise RegionError(file, f"closing marker for region '{name}' has no opening marker")
        if name != open_m.group(1):
            raise RegionError(file, f"region '{open_m.group(1)}' is closed by '/sync:{name}'")
        attrs = dict(_ATTR_RE.findall(open_m.group(2)))
        regions.append(Region(name, attrs, open_m.end(), m.start(), html[open_m.end():m.start()]))
        open_m = None
    if open_m is not None:
        raise RegionError(file, f"region '{open_m.group(1)}' is never closed")
    return regions


def replace_regions(html: str, file: str, render: Callable[[Region], str]) -> str:
    out: list[str] = []
    pos = 0
    for r in parse_regions(html, file):
        out.append(html[pos:r.start])
        out.append(render(r))
        pos = r.end
    out.append(html[pos:])
    return "".join(out)
