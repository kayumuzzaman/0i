#!/usr/bin/env python3
"""Inventory every ``<pre>`` block in the AI Engineering *source* pages.

The pages that own code are the chapter, appendix, part and project HTML files
plus ``capstone.html``, ``index.html`` and ``map.html``.  ``public/`` is a build
 artefact and is never read here.

Run from the repository root::

    uv run --project projects/ai-engineering/tools python tools/snippets.py

Outputs ``docs/code-check/inventory.md`` and ``docs/code-check/inventory.json``.
``--check`` re-generates in memory and fails if the committed files are stale.
Only the standard library is used, so the script also runs under plain python3.
"""

from __future__ import annotations

import argparse
from bisect import bisect_right
from collections import Counter
from dataclasses import asdict, dataclass
from html import unescape
import json
from pathlib import Path
import re
import sys

SCHEMA = "nav4-code-inventory/v1"

TOOLS_DIR = Path(__file__).resolve().parent
BOOK_ROOT = TOOLS_DIR.parent

SOURCE_GLOBS = (
    "chapters/*.html",
    "appendix/*.html",
    "parts/*.html",
    "projects/*.html",
    "capstone.html",
    "index.html",
    "map.html",
    "run-the-code.html",
)

# ---------------------------------------------------------------------------
# Low-level HTML helpers (the pages are trusted, authored source files).
# ---------------------------------------------------------------------------

_TAG_RE = re.compile(r"<[^>]+>")
_BR_RE = re.compile(r"<br\s*/?>", re.I)
_ATTR_RE = re.compile(r'([A-Za-z_:][\w:.-]*)\s*=\s*"([^"]*)"|([A-Za-z_:][\w:.-]*)')
_PRE_RE = re.compile(r"<pre\b([^>]*)>(.*?)</pre>", re.I | re.S)
_CODE_LANG_RE = re.compile(r'<code\b[^>]*class="[^"]*language-([\w-]+)', re.I)
_ANCHOR_RE = re.compile(r"<(section|h[1-6])\b([^>]*)>", re.I)

_SYNC_OPEN_RE = re.compile(
    r'<!--\s*sync:(code|output)((?:\s+[a-z-]+="[^"]*")*)\s*-->', re.S
)
_SYNC_CLOSE_RE = re.compile(r"<!--\s*/sync:(code|output)\s*-->", re.S)


def parse_attrs(raw: str) -> dict[str, str]:
    """Parse the quoted (and bare) attributes of a tag or sync marker."""
    return {
        (m.group(1) or m.group(3)): (m.group(2) or "")
        for m in _ATTR_RE.finditer(raw)
    }


def code_text(body: str) -> str:
    """Turn the inner HTML of a <pre> into the text a reader sees."""
    body = _BR_RE.sub("\n", body)
    return unescape(_TAG_RE.sub("", body)).replace("\xa0", " ")


def _sync_regions(html: str) -> list[tuple[str, dict[str, str], int, int]]:
    """Return ``(kind, attrs, start, end)`` for balanced sync:code/output regions.

    Other sync regions (facts, headers, ...) are ignored.  Malformed or
    unbalanced markers are skipped rather than raising: this is an inventory,
    not the sync validator (``make sync-check`` owns that job).
    """
    events: list[tuple[int, int, str, dict[str, str], int]] = []
    for m in _SYNC_OPEN_RE.finditer(html):
        events.append((m.start(), 1, m.group(1), parse_attrs(m.group(2)), m.end()))
    for m in _SYNC_CLOSE_RE.finditer(html):
        events.append((m.start(), -1, m.group(1), {}, m.end()))
    events.sort(key=lambda e: (e[0], e[1]))

    regions: list[tuple[str, dict[str, str], int, int]] = []
    stack: list[tuple[str, dict[str, str], int]] = []
    for _pos, direction, name, attrs, end in events:
        if direction == 1:
            stack.append((name, attrs, end))
        elif stack and stack[-1][0] == name:
            opened_name, opened_attrs, start = stack.pop()
            regions.append((opened_name, opened_attrs, start, _pos))
    regions.sort(key=lambda r: r[2])
    return regions


def _anchors(html: str) -> tuple[list[int], list[str]]:
    positions: list[int] = []
    ids: list[str] = []
    for m in _ANCHOR_RE.finditer(html):
        anchor_id = parse_attrs(m.group(2)).get("id", "")
        if anchor_id:
            positions.append(m.start())
            ids.append(anchor_id)
    return positions, ids


def nearest_heading_id(positions: list[int], ids: list[str], offset: int) -> str:
    i = bisect_right(positions, offset) - 1
    return ids[i] if i >= 0 else ""


# ---------------------------------------------------------------------------
# Classification.
# ---------------------------------------------------------------------------

_SHELL_START = re.compile(
    r"^(?:cd|make|pnpm|npm|npx|yarn|uv|uvx|python\s+-m|python3\s+-m|pip|pip3|deno|"
    r"node|tsx|git|docker|curl|wget|ollama|export|source|mkdir|cp|mv|rm|touch|"
    r"python(?:\s+-[cm])?|python3(?:\s+-[cm])?|"
    r"cat|echo|sed|grep|find|jupyter|gh|sudo|brew|apt|apt-get|open|code|"
    r"which|env|set|unset|sleep|kill|jq|psql|sqlite3|ssh|ln|tar|chmod)\s+\S",
    re.I,
)
_ENV_ASSIGN = re.compile(r"^[A-Z][A-Z0-9_]*\s*=\s*\w")
_TOML_SECTION = re.compile(r'^\[[A-Za-z0-9_.\-\'"]+\]\s*$')
_SQL_START = re.compile(
    r"^(?:SELECT|WITH|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|VACUUM|EXPLAIN)\b",
    re.I,
)
_DOCKER_START = re.compile(r"^(?:FROM|RUN|CMD|COPY|WORKDIR|EXPOSE|ENV|ARG|ENTRYPOINT)\s+\S")
_YAML_START = re.compile(r"^(?:---\s*$|[A-Za-z0-9_.-]+\s*:\s*\S)")
_JSON_START = re.compile(r'^\{\s*(?:"|\}$)')

_PY_SYNTAX = re.compile(
    r"^(?:import\s+\w|from\s+\w[\w.]*\s+import|def\s+\w|class\s+\w|async\s+def\s+\w|"
    r"with\s+\w.*:|for\s+\w+\s+in\s|if\s+__name__|@\w+)",
    re.M,
)
_TS_SYNTAX = re.compile(
    r"(?:^import\s+.*\sfrom\s|=>|^export\s+(?:default\s+)?(?:async\s+)?function\s|"
    r"^\s*(?:interface|type|enum)\s+\w+\s*[=({]|^const\s+\w+\s*:\s*)",
    re.M,
)
_CODE_MARKERS = re.compile(
    r"(?:^\s*(?:import|from|export|const|let|var|def|class|function|return|await|"
    r"async|if|for|while|try|except|catch|new|throw)\b|=>|\bconsole\.|\bprint\s*\(|"
    r"^\s*\w+\s*=\s*[\(\[\{]|\bprocess\.(?:stdout|env))",
    re.M,
)
_PROSE_MARKERS = re.compile(
    r"[≈×∑√→←≤≥─│┌└┬]|\w[\w\s()]*=\s*[^=]*[+*/^()]|\s->\s"
)
_JSON_LITERAL = re.compile(
    r"^(?:\{\s*\}|\[\s*\]|null|true|false|-?\d+(?:\.\d+)?|\"(?:[^\"\\]|\\.)*\")$", re.I
)
_PSEUDO_MARKERS = re.compile(r"\bfor each\b|\brepeat\b|\buntil\b|←|\.\.\.\s*$|…\s*$", re.I | re.M)


def _meaningful_lines(text: str) -> list[str]:
    return [
        line.strip()
        for line in text.splitlines()
        if line.strip() and not line.strip().startswith(("#", "//", "--", "/*", "*"))
    ]


def looks_like_shell(text: str) -> bool:
    lines = _meaningful_lines(text)
    return bool(lines) and all(_SHELL_START.match(line) for line in lines)


def looks_like_config(text: str) -> str | None:
    lines = _meaningful_lines(text)
    if not lines:
        return None
    head = lines[0]
    if _JSON_START.match(head) and '"' in text:
        return "json"
    if _TOML_SECTION.match(head):
        return "toml"
    if _DOCKER_START.match(head):
        return "dockerfile"
    if _SQL_START.match(head):
        return "sql"
    if _ENV_ASSIGN.match(head) and all(_ENV_ASSIGN.match(line) or line.startswith("export ") for line in lines):
        return "env"
    # A typed Python assignment such as ``CHECKS: list[...] = [`` is not YAML.
    if _YAML_START.match(head) and "=" not in head and not re.match(r"^\w+\s*:\s*\w+\[", head):
        return "yaml"
    return None


def looks_like_prose_diagram(text: str) -> bool:
    lines = _meaningful_lines(text)
    if not lines:
        return False
    if _CODE_MARKERS.search(text) or looks_like_shell(text):
        return False
    return any(_PROSE_MARKERS.search(line) for line in lines)


def looks_like_pseudo(text: str) -> bool:
    lines = _meaningful_lines(text)
    if not lines:
        return False
    if re.search(r"\bfor each\b|\brepeat\b|\buntil\b|←", text, re.I):
        return not _PY_SYNTAX.search(text) and not _TS_SYNTAX.search(text)
    return bool(_PSEUDO_MARKERS.search(text)) and not _CODE_MARKERS.search(text)


def looks_runnable(text: str) -> bool:
    """Does the block look like something that can be run as written?

    Imports, definitions, typed/untyped assignments, calls and shell commands
    are runnable.  Comment-only blocks, bare expressions and blocks with a
    trailing ``...``/``…`` elision are honest fragments.
    """
    lines = _meaningful_lines(text)
    if not lines:
        return False
    if any(re.search(r"(?:\.\.\.|…)\s*$", line) for line in lines):
        return False
    if looks_like_shell(text) or looks_like_config(text):
        return True
    if _CODE_MARKERS.search(text) or _PY_SYNTAX.search(text) or _TS_SYNTAX.search(text):
        return True
    if re.match(r"^\s*[\w.]+(?:\(.*\))?\s*$", lines[-1]) and len(lines) == 1:
        return False  # a bare identifier/expression pasted for illustration
    return False


def classify_language(
    attrs: dict[str, str], text: str, kind: str, code_lang: str = ""
) -> tuple[str, str, str]:
    """Return ``(language, data_lang, inferred_from)``.

    ``language`` is one of ts / py / both / none.  ``both`` means a
    language-agnostic block (shell, config, diagram, pseudo) shown to both
    tracks; ``none`` means plain, unclassifiable text.
    """
    data_lang = attrs.get("data-lang-only", "")
    if data_lang in ("ts", "py"):
        return data_lang, data_lang, "data-lang-only"
    if data_lang == "text":
        return "none", data_lang, "data-lang-only"

    if code_lang in ("ts", "typescript", "javascript", "js", "jsx", "tsx"):
        return "ts", data_lang, "code-class"
    if code_lang in ("py", "python"):
        return "py", data_lang, "code-class"

    # The stripped text no longer has the <code class="language-..."> tag, so
    # infer from syntax only when the code class was absent.
    if _TS_SYNTAX.search(text) and not _PY_SYNTAX.search(text):
        return "ts", data_lang, "syntax"
    if _PY_SYNTAX.search(text) and not _TS_SYNTAX.search(text):
        return "py", data_lang, "syntax"
    if kind in ("shell", "config", "output", "prose-diagram", "pseudo"):
        return "both", data_lang, "language-agnostic"
    return "none", data_lang, "unknown"


# ---------------------------------------------------------------------------
# Inventory.
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Block:
    page: str
    ordinal: int
    heading_id: str
    language: str
    data_lang: str
    inferred_from: str
    synced: bool
    sync_kind: str
    sync_src: str
    kind: str
    first_line: str
    line_count: int
    looks_runnable: bool
    area: str = ""

    def as_dict(self) -> dict:
        return asdict(self)


def area_of(page: str) -> str:
    m = re.match(r"chapters/(\d\d)-", page)
    if m:
        n = int(m.group(1))
        for lo, hi in ((1, 9), (10, 15), (16, 24), (25, 37), (38, 43)):
            if lo <= n <= hi:
                return f"chapters {lo:02d}-{hi:02d}"
        return "chapters other"
    for prefix, label in (
        ("capstone", "capstone"),
        ("projects/", "projects"),
        ("appendix/", "appendix"),
        ("parts/", "parts"),
        ("index", "index"),
        ("map", "map"),
    ):
        if page == prefix or page.startswith(prefix):
            return label
    return "other"


AREA_ORDER = (
    "chapters 01-09",
    "chapters 10-15",
    "chapters 16-24",
    "chapters 25-37",
    "chapters 38-43",
    "capstone",
    "projects",
    "appendix",
    "parts",
    "index",
    "map",
    "other",
)


def parse_html(html: str, page: str) -> list[Block]:
    """Parse one source page into an ordered list of block records."""
    regions = _sync_regions(html)
    anchor_positions, anchor_ids = _anchors(html)
    blocks: list[Block] = []

    for ordinal, m in enumerate(_PRE_RE.finditer(html), start=1):
        offset = m.start()
        attrs = parse_attrs(m.group(1))
        text = code_text(m.group(2))
        lang_match = _CODE_LANG_RE.search(m.group(2))
        code_lang = lang_match.group(1) if lang_match else ""

        # A synced block is one whose <pre> lies inside a balanced sync region.
        sync_kind = ""
        sync_attrs: dict[str, str] = {}
        for name, region_attrs, start, end in regions:
            if start <= offset < end:
                sync_kind, sync_attrs = name, region_attrs
                break
        synced = bool(sync_kind) or bool(attrs.get("data-src"))
        sync_src = attrs.get("data-src", "") or sync_attrs.get("src", "")

        is_output = sync_kind == "output" or 'class="output"' in m.group(1)
        if is_output:
            kind = "output"
        elif looks_like_shell(text):
            kind = "shell"
        elif looks_like_config(text):
            kind = "config"
        elif _JSON_LITERAL.match(text.strip()):
            kind = "output"
        elif code_lang in ("typescript", "ts", "javascript", "js", "tsx"):
            kind = "ts"
        elif code_lang in ("python", "py"):
            kind = "py"
        elif _TS_SYNTAX.search(text) and not _PY_SYNTAX.search(text):
            kind = "ts"
        elif _PY_SYNTAX.search(text) and not _TS_SYNTAX.search(text):
            kind = "py"
        elif looks_like_prose_diagram(text):
            kind = "prose-diagram"
        elif looks_like_pseudo(text):
            kind = "pseudo"
        elif _CODE_MARKERS.search(text) or re.search(r"[{};]|\b\w+\s*\(", text):
            kind = "ts"
        else:
            kind = "prose-diagram"

        language, data_lang, inferred_from = classify_language(attrs, text, kind, code_lang)
        # A synced output block stays an output even when its code class made
        # the first guess a language block.
        if sync_kind == "output" or "class=\"output\"" in m.group(1):
            kind = "output"
        if kind in ("shell", "config"):
            language = "both" if not data_lang else language

        first_line = ""
        for line in text.splitlines():
            if line.strip():
                first_line = line.strip()
                break

        blocks.append(
            Block(
                page=page,
                ordinal=ordinal,
                heading_id=nearest_heading_id(anchor_positions, anchor_ids, offset),
                language=language,
                data_lang=data_lang,
                inferred_from=inferred_from,
                synced=synced,
                sync_kind=sync_kind,
                sync_src=sync_src,
                kind=kind,
                first_line=first_line,
                line_count=len(text.splitlines()),
                looks_runnable=looks_runnable(text),
                area=area_of(page),
            )
        )
    return blocks


def source_pages(book_root: Path) -> list[tuple[str, Path]]:
    """Return ``(page path, absolute file)`` in a stable order."""
    pages: list[tuple[str, Path]] = []
    for pattern in SOURCE_GLOBS:
        for path in sorted(book_root.glob(pattern)):
            pages.append((path.relative_to(book_root).as_posix(), path))
    return pages


def collect(book_root: Path) -> list[Block]:
    blocks: list[Block] = []
    for page, path in source_pages(book_root):
        blocks.extend(parse_html(path.read_text(encoding="utf-8"), page))
    return blocks


def _area_counts(blocks: list[Block]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for area in AREA_ORDER:
        group = [b for b in blocks if b.area == area]
        if not group:
            continue
        out[area] = {
            "total": len(group),
            "synced": sum(b.synced for b in group),
            "unsynced": sum(not b.synced for b in group),
            "unsynced_runnable_ts": sum(
                b.kind == "ts" and b.looks_runnable and not b.synced for b in group
            ),
            "unsynced_runnable_py": sum(
                b.kind == "py" and b.looks_runnable and not b.synced for b in group
            ),
            "unsynced_fragments": sum(
                b.kind in ("ts", "py", "pseudo") and not b.looks_runnable and not b.synced
                for b in group
            ),
            "shell_blocks": sum(b.kind == "shell" for b in group),
            "config_blocks": sum(b.kind == "config" for b in group),
        }
    return out


def build_inventory(book_root: Path) -> dict:
    blocks = collect(book_root)
    by_page = Counter(b.page for b in blocks)
    by_kind = Counter(b.kind for b in blocks)
    return {
        "schema": SCHEMA,
        "source_globs": list(SOURCE_GLOBS),
        "summary": {
            "total_blocks": len(blocks),
            "pages": len(by_page),
            "by_kind": dict(sorted(by_kind.items())),
            "by_page": dict(sorted(by_page.items())),
            "synced": sum(b.synced for b in blocks),
            "unsynced": sum(not b.synced for b in blocks),
            "runnable": sum(b.looks_runnable for b in blocks),
            "unsynced_runnable_ts": sum(
                b.kind == "ts" and b.looks_runnable and not b.synced for b in blocks
            ),
            "unsynced_runnable_py": sum(
                b.kind == "py" and b.looks_runnable and not b.synced for b in blocks
            ),
            "areas": _area_counts(blocks),
        },
        "blocks": [b.as_dict() for b in blocks],
    }


def _md_cell(text: str, limit: int = 90) -> str:
    cell = text.replace("|", "\\|").replace("\n", " ")
    cell = re.sub(r"\s+", " ", cell).strip()
    return cell if len(cell) <= limit else cell[: limit - 1] + "…"


def render_markdown(inventory: dict) -> str:
    s = inventory["summary"]
    lines = [
        "# AI Engineering code-block inventory",
        "",
        f"Schema: `{inventory['schema']}`. Generated from the source pages by "
        "`tools/snippets.py`; `public/` is never read. Machine-readable copy: "
        "`inventory.json`.",
        "",
        f"**{s['total_blocks']} `<pre>` blocks** across {s['pages']} pages "
        f"({s['synced']} synced, {s['unsynced']} unsynced). "
        f"Kinds: " + ", ".join(f"{k} {v}" for k, v in s["by_kind"].items()) + ".",
        "",
        "A block is *synced* when its `<pre>` sits inside a `sync:code` or "
        "`sync:output` region; the file it points to is taken from `data-src` "
        "(falling back to the marker's `src`). *Runnable* means imports, "
        "definitions, assignments, calls or commands appear as written; a "
        "trailing `...`/`…` or a comment-only block is a fragment. `both` in "
        "the language column means language-agnostic (shell/config/diagram).",
        "",
        "## Counts per page and kind",
        "",
        "| Page | Blocks | ts | py | shell | config | output | prose-diagram | pseudo | synced | unsynced runnable ts/py |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for page, blocks in _group_by_page(inventory["blocks"]):
        kinds = Counter(b["kind"] for b in blocks)
        runnable = sum(
            b["kind"] in ("ts", "py") and b["looks_runnable"] and not b["synced"]
            for b in blocks
        )
        lines.append(
            f"| {page} | {len(blocks)} | {kinds['ts']} | {kinds['py']} | {kinds['shell']} | "
            f"{kinds['config']} | {kinds['output']} | {kinds['prose-diagram']} | "
            f"{kinds['pseudo']} | {sum(b['synced'] for b in blocks)} | {runnable} |"
        )

    lines += ["", "## Work lists by area", ""]
    lines += [
        "These are the unsynced blocks that must stay runnable or carry a "
        "caption pointing at a tested file, plus the shell/config blocks the smoke script owns "
        "(C3).",
        "",
        "| Area | total | synced | unsynced | runnable ts | runnable py | fragments | shell | config |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for area in AREA_ORDER:
        c = s["areas"].get(area)
        if not c:
            continue
        lines.append(
            f"| {area} | {c['total']} | {c['synced']} | {c['unsynced']} | "
            f"{c['unsynced_runnable_ts']} | {c['unsynced_runnable_py']} | "
            f"{c['unsynced_fragments']} | {c['shell_blocks']} | {c['config_blocks']} |"
        )

    lines += ["", "## Blocks per page", ""]
    for page, blocks in _group_by_page(inventory["blocks"]):
        lines += [f"### {page}", ""]
        lines += [
            "| # | heading | language | synced / file | kind | runnable | lines | first line |",
            "|---:|---|---|---|---|:---:|---:|---|",
        ]
        for b in blocks:
            sync = (
                f"{b['sync_kind']}: `{b['sync_src']}`" if b["synced"] else "no"
            )
            lines.append(
                f"| {b['ordinal']} | `{_md_cell(b['heading_id'], 40)}` | {b['language']} | "
                f"{_md_cell(sync, 60)} | {b['kind']} | "
                f"{'yes' if b['looks_runnable'] else 'no'} | {b['line_count']} | "
                f"`{_md_cell(b['first_line'])}` |"
            )
        lines.append("")
    return "\n".join(lines) + "\n"


def _group_by_page(blocks: list[dict]) -> list[tuple[str, list[dict]]]:
    grouped: dict[str, list[dict]] = {}
    for b in blocks:
        grouped.setdefault(b["page"], []).append(b)
    return list(grouped.items())


def write_inventory(book_root: Path, out_dir: Path | None = None) -> dict:
    inventory = build_inventory(book_root)
    out = out_dir or (book_root / "docs" / "code-check")
    out.mkdir(parents=True, exist_ok=True)
    (out / "inventory.json").write_text(
        json.dumps(inventory, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (out / "inventory.md").write_text(render_markdown(inventory), encoding="utf-8")
    return inventory


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=BOOK_ROOT, help="AI Engineering book root")
    parser.add_argument("--out", type=Path, help="output directory (default: <root>/docs/code-check)")
    parser.add_argument("--check", action="store_true", help="fail if committed output is stale")
    args = parser.parse_args(argv)

    inventory = build_inventory(args.root)
    out = args.out or (args.root / "docs" / "code-check")
    md = render_markdown(inventory)
    js = json.dumps(inventory, indent=2, ensure_ascii=False) + "\n"
    s = inventory["summary"]
    print(f"{s['total_blocks']} pre blocks on {s['pages']} pages: {s['by_kind']}")
    print(f"synced {s['synced']}, unsynced {s['unsynced']}, "
          f"unsynced runnable ts/py {s['unsynced_runnable_ts']}/{s['unsynced_runnable_py']}")
    if args.check:
        stale = []
        if not (out / "inventory.md").exists() or (out / "inventory.md").read_text(encoding="utf-8") != md:
            stale.append("inventory.md")
        if not (out / "inventory.json").exists() or (out / "inventory.json").read_text(encoding="utf-8") != js:
            stale.append("inventory.json")
        if stale:
            print(f"STALE: {', '.join(stale)} (run tools/snippets.py)", file=sys.stderr)
            return 1
        print("inventory.md and inventory.json are current")
        return 0
    out.mkdir(parents=True, exist_ok=True)
    (out / "inventory.md").write_text(md, encoding="utf-8")
    (out / "inventory.json").write_text(js, encoding="utf-8")
    print(f"wrote {out / 'inventory.md'} and {out / 'inventory.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
