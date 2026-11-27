"""File-backed, non-executing sync regions.

    <!-- sync:code src="code/py/examples/05/budget.py" lang="py" region="budget" -->
    <!-- /sync:code -->
    <!-- sync:output src="code/py/examples/05/budget.txt" lang="py" -->
    <!-- /sync:output -->

Both require src and lang (ts, py, or text). Only code accepts region. A named
selection uses whole-line `# region NAME` / `# endregion NAME` in Python, or
`// #region NAME` / `// #endregion NAME` in TypeScript (#region also works in
Python). Names must match, be unique, and never nest. Markers are excluded from
selected text; no line-number selection, execution, dedenting, or interpolation.
Newlines are normalized to LF. Whole-file code retains its region markers.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from html import escape
from pathlib import Path, PurePosixPath

from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import PythonLexer, TextLexer, TypeScriptLexer
from pygments.token import Comment, Keyword, Literal, Name, Number, Operator, Punctuation, String

from bookkit.regions import OPEN_RE, Region, RegionError, RenderError, parse_regions

# Pygments supplies the token *kinds*; W1-D's --syn-* tokens supply the colours in each theme.
CODE_STYLE = "one-dark"
_LEXERS = {"ts": TypeScriptLexer, "py": PythonLexer, "text": TextLexer}
_LANGUAGES = {"ts": "typescript", "py": "python", "text": "text"}
_LABELS = {"ts": "TypeScript", "py": "Python"}
_ATTR_RE = re.compile(r'([a-z-]+)="([^"]*)"')
_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_-]*")
_MARKER = re.compile(r"\s*(?://\s*#|#\s*)(end)?region\s+([A-Za-z][A-Za-z0-9_-]*)\s*")
_MARKER_START = re.compile(r"\s*(?://\s*#|#\s*)(?:end)?region\b")


def _tok_class(ttype) -> str:
    """Map a Pygments token type to the one syntax class the CSS palette owns."""
    if ttype in Keyword.Type or ttype in Name.Class or ttype in Name.Builtin:
        return "tok-t"
    if ttype in Keyword:
        return "tok-k"
    if ttype in String:
        return "tok-s"
    if ttype in Number or ttype in Literal:
        return "tok-n"
    if ttype in Comment:
        return "tok-c"
    if ttype in Name.Function or ttype in Name.Decorator:
        return "tok-f"
    if ttype in Name:
        return "tok-v"
    if ttype in Operator:
        return "tok-o"
    if ttype in Punctuation:
        return "tok-p"
    return ""  # plain text inherits --syn-plain


class _TokFormatter(HtmlFormatter):
    """HtmlFormatter that emits tok-* classes instead of Pygments' own short classes.

    One class per token avoids the multi-class chains HtmlFormatter normally emits,
    and noclasses=False means no inline ``style="color:#…"`` ever reaches the page.
    """

    def _get_css_classes(self, ttype) -> str:
        return _tok_class(ttype)


@dataclass(frozen=True)
class _Group:
    """A code group: one or two sync regions rendered into a single .zi-code wrapper."""

    gid: str
    members: tuple[tuple[str, dict[str, str]], ...]


# sync_site() calls validate_snippet_markers(page_html, page) immediately before
# rendering that page's regions. The pairing map is rebuilt there, so render_snippet
# can emit both panels of a TS/Python pair as one wrapper without touching sync.py
# or render.py (owned by other agents). Calls outside sync get a single-panel wrapper.
_GROUPS: dict[tuple[str, tuple[tuple[str, str], ...]], _Group] = {}


def _group_key(kind: str, attrs: dict[str, str]) -> tuple[str, tuple[tuple[str, str], ...]]:
    return (kind, tuple(sorted(attrs.items())))


def _base(src: str) -> str:
    """Shared identity for the TS/Python sources of one snippet (kebab vs snake)."""
    base = re.sub(r"^code/(?:ts|py)/", "", src)
    base = re.sub(r"\.(?:ts|py|txt)$", "", base)
    return base.replace("_", "-")


def _build_groups(html: str) -> None:
    markers: list[tuple[str, dict[str, str]]] = []
    for match in OPEN_RE.finditer(html):
        if match.group(1) in {"code", "output"}:
            attrs = dict(_ATTR_RE.findall(match.group(2)))
            if attrs.get("lang") in _LABELS:
                markers.append((match.group(1), attrs))

    buckets: dict[tuple, list[int]] = defaultdict(list)
    for index, (kind, attrs) in enumerate(markers):
        buckets[(kind, attrs.get("region", ""), _base(attrs["src"]))].append(index)

    pairs: list[tuple[int, int]] = []
    used: set[int] = set()
    for indices in buckets.values():
        ts = [i for i in indices if markers[i][1]["lang"] == "ts"]
        py = [i for i in indices if markers[i][1]["lang"] == "py"]
        for a, b in zip(ts, py):
            pairs.append((a, b))
            used.update((a, b))

    # Some pages use different file paths for the two languages, or reverse their
    # order. Pair the remaining single ts/py blocks by snippet kind and region name.
    fallback: dict[tuple, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    for index, (kind, attrs) in enumerate(markers):
        if index not in used:
            fallback[(kind, attrs.get("region", ""))][attrs["lang"]].append(index)
    for langs in fallback.values():
        for a, b in zip(langs.get("ts", []), langs.get("py", [])):
            pairs.append((a, b))
            used.update((a, b))

    groups: list[tuple[int, ...]] = [*pairs, *((i,) for i in range(len(markers)) if i not in used)]
    seen: set[str] = set()
    for indices in groups:
        members = tuple(markers[i] for i in indices)
        kind, attrs = members[0]
        slug = _base(attrs["src"]).replace("/", "-")
        if attrs.get("region"):
            slug += "-" + attrs["region"]
        gid = re.sub(r"[^A-Za-z0-9_-]+", "-", slug).strip("-") or "snippet"
        if gid in seen:
            suffix = 2
            while f"{gid}-{suffix}" in seen:
                suffix += 1
            gid = f"{gid}-{suffix}"
        seen.add(gid)
        group = _Group(gid, members)
        for member in members:
            _GROUPS[_group_key(*member)] = group


def validate_snippet_markers(html: str, file: str) -> None:
    """Call before generic region parsing, which otherwise loses duplicate attrs.

    The shared parser only recognizes well-formed double-quoted attributes. This
    preflight also catches misspelled/single-quoted/unclosed snippet comments so
    sync cannot silently keep stale snippet HTML. Other region kinds are untouched.
    """
    found = False
    for marker in re.finditer(r"<!--\s*/?sync:(?:code|output)\b", html):
        found = True
        end = html.find("-->", marker.end())
        raw = html[marker.start():end + 3] if end != -1 else html[marker.start():]
        if raw.startswith("<!-- /sync:") and re.fullmatch(r"<!-- /sync:(?:code|output) -->", raw):
            continue
        match = OPEN_RE.fullmatch(raw)
        if not match:
            raise RenderError("snippet-attrs", f"malformed snippet marker in {file}: {raw!r}")
        keys = re.findall(r'([a-z-]+)="[^"]*"', match.group(2))
        if len(keys) != len(set(keys)):
            raise RenderError("snippet-attrs", f"duplicate snippet attributes in {file}")
    _GROUPS.clear()
    if found:
        try:
            parse_regions(html, file)
        except RegionError as exc:
            raise RenderError("snippet-region", str(exc)) from exc
        _build_groups(html)


def read_source(root: Path, src: str) -> str:
    """Read a UTF-8 regular file within root; reject traversal and symlink escapes."""
    path = PurePosixPath(src)
    if (not src or path.is_absolute() or "\\" in src or ":" in src
            or any(part in {"", ".", ".."} for part in src.split("/"))
            or any(ord(char) < 32 for char in src)):
        raise RenderError("snippet-path", f"src must be a repository-relative POSIX path: {src!r}")
    try:
        base = root.resolve(strict=True)
        file = (base / path).resolve(strict=True)
        if not file.is_relative_to(base) or not file.is_file():
            raise RenderError("snippet-path", f"src is not a regular file inside the repository: {src}")
        return file.read_text(encoding="utf-8")
    except (OSError, RuntimeError, ValueError) as exc:
        raise RenderError("snippet-source", f"cannot read {src}: {exc}") from exc


def select_region(text: str, name: str, src: str) -> str:
    """Validate all markers, then select exactly one non-nesting named region."""
    selected: dict[str, str] = {}
    current: str | None = None
    start = 0
    lines = text.splitlines(keepends=True)
    for index, line in enumerate(lines):
        marker = _MARKER.fullmatch(line)
        if not marker:
            if _MARKER_START.match(line):
                raise RenderError("snippet-region", f"malformed region marker in {src}:{index + 1}")
            continue
        closing, label = marker.groups()
        if closing:
            if current != label:
                raise RenderError("snippet-region", f"unmatched endregion {label} in {src}:{index + 1}")
            selected[label] = "".join(lines[start:index])
            current = None
        else:
            if current is not None or label in selected:
                raise RenderError("snippet-region", f"nested or duplicate region {label} in {src}:{index + 1}")
            current, start = label, index + 1
    if current is not None or name not in selected:
        raise RenderError("snippet-region", f"unclosed or missing region {name} in {src}")
    return selected[name]


def _panel(root: Path, kind: str, attrs: dict[str, str], panel_id: str | None,
           role_attrs: str) -> str:
    """One visible no-JS panel: the language label followed by the pre/code pair."""
    src, lang = attrs["src"], attrs["lang"]
    text = read_source(root, src)
    if "region" in attrs:
        text = select_region(text, attrs["region"], src)
    if kind == "code":
        # nowrap prevents wrappers; strip/ensure preserve source whitespace byte-for-byte.
        body = highlight(text, _LEXERS[lang](stripnl=False, ensurenl=False),
                         _TokFormatter(nowrap=True, noclasses=False, style=CODE_STYLE))
        # Pygments adds a final LF even when the input does not have one.
        if not text.endswith("\n") and body.endswith("\n"):
            body = body[:-1]
    else:
        body = escape(text, quote=True)
    hook = f' data-lang-only="{lang}"' if lang != "text" else ""
    label = ""
    if lang != "text":
        name = _LABELS[lang] + (" output" if kind == "output" else "")
        label = f'<div class="lang-label nojs-label"{hook}>{name}</div>'
    ident = f' id="{panel_id}"' if panel_id else ""
    return (f'{label}<pre class="{kind}"{ident}{role_attrs}{hook} data-src="{escape(src, quote=True)}"'
            f' tabindex="0"><code class="language-{_LANGUAGES[lang]}">{body}</code></pre>\n')


def render_snippet(root: Path | None, region: Region) -> str:
    allowed = {"src", "lang", "region"} if region.name == "code" else {"src", "lang"}
    attrs = region.attrs
    if (region.name not in {"code", "output"} or set(attrs) - allowed
            or not {"src", "lang"} <= attrs.keys()
            or attrs.get("lang") not in _LEXERS
            or ("region" in attrs and not _NAME.fullmatch(attrs["region"]))):
        raise RenderError("snippet-attrs", f"invalid sync:{region.name} attributes: {attrs!r}")
    if root is None:
        raise RenderError("snippet-root", "code/output rendering requires an explicit repository root")
    root = Path(root)

    group = _GROUPS.get(_group_key(region.name, attrs))
    members = group.members if group else ((region.name, attrs),)
    key = _group_key(region.name, attrs)
    index = next((i for i, m in enumerate(members) if _group_key(*m) == key), 0)
    # The first region of a pair emits the whole wrapper; its sibling emits nothing.
    if len(members) > 1 and index > 0:
        return ""
    gid = group.gid if group else (
        re.sub(r"[^A-Za-z0-9_-]+", "-", _base(attrs["src"])).strip("-") or "snippet")

    tabs = ""
    if len(members) > 1:
        buttons = []
        for n, lang in enumerate(("ts", "py")):
            selected = "true" if n == 0 else "false"
            tabindex = "0" if n == 0 else "-1"
            buttons.append(
                f'      <button type="button" role="tab" id="{gid}-{lang}-tab"'
                f' aria-controls="{gid}-{lang}" aria-selected="{selected}" tabindex="{tabindex}"'
                f' data-lang="{lang}">{_LABELS[lang]}</button>')
        tabs = ('    <div class="zi-code-tabs" role="tablist" aria-label="Code language" hidden>\n'
                + "\n".join(buttons) + "\n    </div>\n")

    panels = []
    for lang in ("ts", "py") if len(members) > 1 else (attrs["lang"],):
        member = next((m for m in members if m[1].get("lang") == lang), None)
        if member is None:
            continue
        if len(members) > 1:
            panel_id = f"{gid}-{lang}"
            role_attrs = f' role="tabpanel" aria-labelledby="{gid}-{lang}-tab"'
        else:
            panel_id, role_attrs = None, ""
        panels.append(_panel(root, member[0], member[1], panel_id, role_attrs))
    body = "".join(panels)
    return (f'\n<div class="zi-code" data-code-group>\n'
            f'  <div class="zi-code-head">\n{tabs}'
            f'    <button type="button" class="zi-code-copy" data-code-copy>Copy</button>\n'
            f'  </div>\n{body}</div>\n')
