"""A deliberately small YAML reader for the GitHub Actions workflow in this lab.

The book adds no YAML dependency, so this reads only the subset the workflow
uses: block mappings, block lists, `|` literal blocks, plain and quoted
scalars, and comments. Every scalar stays a string. Anything else (flow
collections, anchors, `>` folding, tabs) raises ValueError, so a test can never
pass on a silent misreading.
"""

import re
from dataclasses import dataclass

type Yaml = str | None | list[Yaml] | dict[str, Yaml]

KEY = re.compile(r"""^([A-Za-z0-9_.-]+|"[^"]*"|'[^']*'):(?:\s+|$)""")


@dataclass(frozen=True)
class _Line:
    indent: int
    text: str
    raw: str


def _strip_comment(text: str) -> str:
    quote = ""
    for i, c in enumerate(text):
        if quote:
            if c == quote:
                quote = ""
        elif c in "\"'":
            quote = c
        elif c == "#" and (i == 0 or text[i - 1].isspace()):
            return text[:i].rstrip()
    return text.rstrip()


def _scalar(text: str) -> str | None:
    t = text.strip()
    if t in ("", "~", "null"):
        return None
    if t.startswith("'"):
        if len(t) < 2 or not t.endswith("'"):
            raise ValueError(f"bad quote: {t}")
        return t[1:-1].replace("''", "'")
    if t.startswith('"'):
        if len(t) < 2 or not t.endswith('"'):
            raise ValueError(f"bad quote: {t}")
        return re.sub(r'\\(["\\])', r"\1", t[1:-1])
    if t[0] in "[{&*!>|%@`":
        raise ValueError(f"unsupported YAML: {t}")
    return t


class _Reader:
    def __init__(self, source: str) -> None:
        if "\t" in source:
            raise ValueError("tabs are not supported")
        raw = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        self.lines = [
            _Line(len(r) - len(r.lstrip()), _strip_comment(r.strip()), r) for r in raw
        ]
        self.i = 0

    def skip_blank(self) -> None:
        while self.i < len(self.lines) and self.lines[self.i].text == "":
            self.i += 1

    def current(self) -> _Line | None:
        return self.lines[self.i] if self.i < len(self.lines) else None

    def block(self, indent: int) -> Yaml:
        self.skip_blank()
        first = self.current()
        if first is None or first.indent < indent:
            return None
        if first.text == "-" or first.text.startswith("- "):
            return self.list(first.indent)
        return self.mapping(first.indent)

    def value(self, rest: str, indent: int) -> Yaml:
        if rest in ("|", "|-"):
            return self.literal(indent)
        if rest == "":
            self.skip_blank()
            nxt = self.current()
            return self.block(nxt.indent) if nxt and nxt.indent > indent else None
        return _scalar(rest)

    def literal(self, indent: int) -> str:
        body: list[str] = []
        base = -1
        while (line := self.current()) is not None:
            if line.raw.strip() and line.indent <= indent:
                break
            if line.raw.strip() and base < 0:
                base = line.indent
            body.append(line.raw)
            self.i += 1
        while body and not body[-1].strip():
            body.pop()
        return "\n".join(r[max(base, 0):] for r in body) + "\n"

    def mapping(self, indent: int, first_text: str | None = None) -> Yaml:
        out: dict[str, Yaml] = {}
        text = first_text
        while True:
            if text is None:
                self.skip_blank()
                line = self.current()
                if line is None or line.indent != indent or line.text.startswith("- "):
                    break
                text = line.text
                self.i += 1
            match = KEY.match(text)
            if not match:
                raise ValueError(f'expected "key: value", got: {text}')
            name = _scalar(match.group(1)) or ""
            if name in out:
                raise ValueError(f"duplicate key: {name}")
            out[name] = self.value(text[match.end():].strip(), indent)
            text = None
        return out

    def list(self, indent: int) -> Yaml:
        out: list[Yaml] = []
        while True:
            self.skip_blank()
            line = self.current()
            if (
                line is None
                or line.indent != indent
                or not (line.text == "-" or line.text.startswith("- "))
            ):
                break
            self.i += 1
            rest = line.text[1:].strip()
            if rest == "":
                out.append(self.block(indent + 1))
            elif KEY.match(rest):
                out.append(self.mapping(indent + 2, rest))
            else:
                out.append(_scalar(rest))
        return out


def parse_workflow(source: str) -> Yaml:
    reader = _Reader(source)
    doc = reader.block(0)
    reader.skip_blank()
    if (line := reader.current()) is not None:
        raise ValueError(f"could not read line {reader.i + 1}: {line.raw}")
    return doc
