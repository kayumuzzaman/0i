"""Project C's document corpus: the 40 Kestrel documents, read from disk.

## Where each document's text comes from

The corpus is mixed on purpose. Thirty-four documents are Markdown files and
six are PDFs, and the project reads **both**:

- a Markdown document's text is the file, read as UTF-8;
- a PDF document's text is extracted from the PDF's own bytes by
  :func:`extract_pdf_text`, a minimal reader written for this project.

The source of every document's text is recorded in its ``textSource`` field,
so a reader (and a test) can see which of the two happened. Nothing is copied
into the project: the PDFs are the shipped Kestrel PDFs, read from
``code/shared/kestrel/full/documents/``.

## Why a minimal PDF reader, and not a library

The Kestrel PDFs are **born-digital text PDFs**: uncompressed streams whose
text operators (``Tj``) hold the document's lines. A reader that finds those
operators and unescapes their literals is enough, and it is about forty lines
of code. A third-party PDF library would be a bigger dependency than the
whole rest of the project, and the book does not add one.

What this reader does **not** do is everything a real PDF library does. It
does not decompress Flate streams, does not read embedded fonts, does not
reconstruct the page layout and does not do OCR. A scanned page has no text
operators, so this reader returns nothing for it -- which is the honest
answer for a text-only reader, and the reason the project's ingestion
reports a document with no extracted text rather than indexing an empty
successful document.

## The permission metadata is not the reader's job

The tenant and the access groups come from the shared corpus's own record of
each document, so the reader and the permission filter cannot disagree about
who may read what. The shared layer's ``applyAccessFilter`` is what applies
them.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, TypedDict

from shared.retrieval import loadCorpus

#: The folder the Kestrel fixtures live in, relative to this file.
#:
#: ``solution/documents.py`` -> ``code/py/projects/c-docs-qa/solution`` is four
#: levels below ``code``, so the fixtures are at ``code/shared/kestrel/full``.
KESTREL = Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full"


class KestrelDocument(TypedDict):
    """One Kestrel document, as this project reads it."""

    id: str
    title: str
    tenantId: str
    accessGroups: list[str]
    mediaType: str
    sourcePath: str
    text: str
    textSource: str


class KestrelUser(TypedDict):
    """One Kestrel user, as the fixture holds them."""

    id: str
    tenantId: str
    accessGroups: list[str]
    displayName: str


class KestrelQuestion(TypedDict):
    """One labelled Kestrel question."""

    id: str
    text: str
    referenceAnswer: str
    relevantDocIds: list[str]
    split: str
    tenantId: str
    userId: str


class AclCase(TypedDict):
    """One access-control case from the Kestrel fixture."""

    id: str
    docId: str
    userId: str
    tenantId: str
    accessGroups: list[str]
    expectedAllow: bool
    reason: str


#: The ids of the PDF documents in the corpus.
#:
#: Six of the Kestrel documents are PDFs and thirty-four are Markdown. The
#: list is here so the acceptance test can check that every one of them was
#: really read as a PDF.
PDF_DOCUMENT_IDS = (
    "KES-DOC-011",
    "KES-DOC-018",
    "KES-DOC-027",
    "KES-DOC-029",
    "KES-DOC-035",
    "KES-DOC-037",
)


# -------------------------------------------------------------------------
# The minimal PDF text reader.
# -------------------------------------------------------------------------

_STREAM = re.compile(r"stream\r?\n(.*?)\r?\nendstream", re.DOTALL)
_LITERAL = re.compile(r"\(((?:\\.|[^\\()])*)\)")
_OPERATOR = re.compile(r"^\s*(Tj|TJ|'|\")")


def strip_front_matter(text: str) -> str:
    """The body of a Markdown document: the file without its YAML front matter.

    The Kestrel Markdown files open with a metadata block::

        ---
        id: KES-DOC-001
        tenant_id: kestrel-platform
        access_groups: ["engineering","support"]
        synthetic: true
        notice: SYNTHETIC FICTION: ...
        ---

    That block is the document's *metadata*, not its text. The PDFs carry no
    such block -- the PDF writer puts no metadata header in the file at all,
    and the permissions live in the fixture's own record instead. So the
    ingestion strips the front matter, and both formats then hold the same
    canonical body: the Markdown file's body and the PDF's extracted text
    differ only in how the lines are wrapped.

    A file with no front matter is returned unchanged.
    """
    match = re.match(r"^---\r?\n(.*?)\r?\n---\r?\n?", text, re.DOTALL)
    if match is None:
        return text
    return text[match.end() :]


def extract_pdf_text(data: bytes | str) -> str:
    """The text of a PDF, or ``""`` when the PDF holds no readable text.

    The reader looks for the content streams and reads their text-showing
    operators. Three operators matter for the Kestrel PDFs:

    - ``Tj``: show the string in the literal parentheses that follow it;
    - ``TJ``: show an array of strings and numbers, where a number moves the
      cursor and a string is shown;
    - ``'`` and ``"``: show a string and move to the next line.

    A string literal may escape its parentheses and backslashes, so those are
    unescaped on the way out.

    **What it does not do.** It does not decompress a Flate stream, does not
    read an embedded font's encoding and does not reconstruct the page. A PDF
    that stores its text in a compressed stream therefore yields nothing here,
    and so does a scanned page. Both are reported as "no text extracted" rather
    than silently indexed as an empty successful document.
    """
    # region pdf-reader
    raw = data if isinstance(data, str) else data.decode("latin-1")
    lines: list[str] = []
    for match in _STREAM.finditer(raw):
        lines.extend(_stream_text(match.group(1) or ""))
    return "\n".join(lines)
    # endregion pdf-reader


def _stream_text(stream: str) -> list[str]:
    """The text a PDF content stream shows, line by line."""
    lines: list[str] = []
    for match in _LITERAL.finditer(stream):
        after = stream[match.end() :]
        if _OPERATOR.match(after) is None:
            continue
        lines.append(_unescape(match.group(1) or ""))
    return lines


def _unescape(text: str) -> str:
    """Undo the backslash escapes inside a PDF literal string."""
    out: list[str] = []
    index = 0
    escapes = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f"}
    while index < len(text):
        char = text[index]
        if char != "\\":
            out.append(char)
            index += 1
            continue
        index += 1
        if index >= len(text):
            break
        nxt = text[index]
        index += 1
        if nxt == "\n":
            # A line continuation: the escape and the newline both vanish.
            continue
        out.append(escapes.get(nxt, nxt))
    return "".join(out)


# -------------------------------------------------------------------------
# The fixture readers.
# -------------------------------------------------------------------------


def _read_jsonl(path: Path) -> list[dict[str, Any]]:
    """Read a JSON Lines fixture, skipping its ``#`` comment header."""
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").split("\n"):
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#"):
            continue
        rows.append(json.loads(trimmed))
    return rows


_cachedDocuments: list[KestrelDocument] | None = None
_cachedUsers: list[KestrelUser] | None = None
_cachedQuestions: list[KestrelQuestion] | None = None
_cachedAclCases: list[AclCase] | None = None


def _corpus_permissions() -> dict[str, dict[str, Any]]:
    """The shared corpus's own record of each document's permissions."""
    corpus = loadCorpus()
    return {
        document["id"]: {
            "tenantId": document["tenantId"],
            "accessGroups": list(document["accessGroups"]),
        }
        for document in corpus["documents"]
    }


def load_documents() -> list[KestrelDocument]:
    """The 40 Kestrel documents, read from the fixture folder.

    Each document's text comes from its own file: the Markdown files are read
    as they are, and the PDFs go through :func:`extract_pdf_text`. The
    permission metadata comes from the shared corpus, so the two cannot drift
    apart.
    """
    global _cachedDocuments
    if _cachedDocuments is not None:
        return _cachedDocuments
    permissions = _corpus_permissions()
    documents: list[KestrelDocument] = []
    for row in _read_jsonl(KESTREL / "documents.jsonl"):
        document_id = str(row.get("id", ""))
        media_type = str(row.get("media_type", ""))
        source_path = str(row.get("source_path", ""))
        is_pdf = media_type == "application/pdf"
        raw = (KESTREL / source_path).read_bytes()
        text = extract_pdf_text(raw) if is_pdf else strip_front_matter(raw.decode("utf-8"))
        permission = permissions.get(document_id, {})
        documents.append(
            {
                "id": document_id,
                "title": str(row.get("title", document_id)),
                "tenantId": str(permission.get("tenantId", row.get("tenant_id", ""))),
                "accessGroups": list(permission.get("accessGroups", [])),
                "mediaType": media_type,
                "sourcePath": source_path,
                "text": text,
                "textSource": "pdf" if is_pdf else "markdown",
            }
        )
    _cachedDocuments = documents
    return documents


def load_users() -> list[KestrelUser]:
    """The 10 Kestrel users."""
    global _cachedUsers
    if _cachedUsers is None:
        _cachedUsers = [
            {
                "id": str(row.get("id", "")),
                "tenantId": str(row.get("tenant_id", "")),
                "accessGroups": list(row.get("access_groups") or []),
                "displayName": str(row.get("display_name", "")),
            }
            for row in _read_jsonl(KESTREL / "users.jsonl")
        ]
    return _cachedUsers


def load_questions() -> list[KestrelQuestion]:
    """The 100 labelled Kestrel questions.

    **The reference answer never reaches a model input.** It is read here so
    the acceptance test can prove it is absent from every request body, and
    nowhere else.
    """
    global _cachedQuestions
    if _cachedQuestions is None:
        _cachedQuestions = [
            {
                "id": str(row.get("id", "")),
                "text": str(row.get("question", "")),
                "referenceAnswer": str(row.get("reference_answer", "")),
                "relevantDocIds": list(row.get("relevant_doc_ids") or []),
                "split": str(row.get("split", "train")),
                "tenantId": str(row.get("tenant_id", "")),
                "userId": str(row.get("user_id", "")),
            }
            for row in _read_jsonl(KESTREL / "questions.jsonl")
        ]
    return _cachedQuestions


def load_acl_cases() -> list[AclCase]:
    """The 400 access-control cases."""
    global _cachedAclCases
    if _cachedAclCases is None:
        _cachedAclCases = [
            {
                "id": str(row.get("id", "")),
                "docId": str(row.get("doc_id", "")),
                "userId": str(row.get("user_id", "")),
                "tenantId": str(row.get("tenant_id", "")),
                "accessGroups": list(row.get("access_groups") or []),
                "expectedAllow": bool(row.get("expected_allow")),
                "reason": str(row.get("reason", "")),
            }
            for row in _read_jsonl(KESTREL / "acl_cases.jsonl")
        ]
    return _cachedAclCases


__all__ = [
    "KESTREL",
    "PDF_DOCUMENT_IDS",
    "AclCase",
    "KestrelDocument",
    "KestrelQuestion",
    "KestrelUser",
    "extract_pdf_text",
    "load_acl_cases",
    "load_documents",
    "load_questions",
    "load_users",
    "strip_front_matter",
]
