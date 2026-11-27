"""Project C starter: the document corpus. This file is yours.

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
answer for a text-only reader.

## The permission metadata is not the reader's job

The tenant and the access groups come from the shared corpus's own record of
each document, so the reader and the permission filter cannot disagree about
who may read what. The shared layer's ``applyAccessFilter`` is what applies
them.

## The steps

  1. ``strip_front_matter()``: take a Markdown file's body, without its YAML
     front matter
  2. ``extract_pdf_text()``: read a PDF's text-showing operators
  3. ``load_documents()``: read the 40 documents, each from its own file
  4. ``load_users()``, ``load_questions()``, ``load_acl_cases()``: read the
     fixtures

Check with ``uv run project C``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypedDict

from shared.retrieval import loadCorpus

#: The folder the Kestrel fixtures live in, relative to this file.
#:
#: ``starter/documents.py`` -> ``code/py/projects/c-docs-qa/starter`` is four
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
    canonical body.

    A file with no front matter is returned unchanged.
    """
    # TODO step 1: return the text after a leading ``---`` front-matter block,
    # and the text unchanged when there is no such block.
    raise NotImplementedError("TODO step 1: strip the YAML front matter")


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
    """
    # TODO step 2: find the ``stream`` ... ``endstream`` blocks, read the
    # literal strings that a text operator (``Tj``, ``TJ``, ``'``, ``"``)
    # shows, unescape them and join them with newlines. A PDF with no text
    # operator gives "".
    raise NotImplementedError("TODO step 2: read the text-showing operators")


def _read_jsonl(path: Path) -> list[dict[str, Any]]:  # pyright: ignore[reportUnusedFunction]  (step 3 uses it)
    """Read a JSON Lines fixture, skipping its ``#`` comment header."""
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").split("\n"):
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#"):
            continue
        rows.append(json.loads(trimmed))
    return rows


def _corpus_permissions() -> dict[str, dict[str, Any]]:  # pyright: ignore[reportUnusedFunction]  (step 3 uses it)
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
    # TODO step 3: read ``documents.jsonl``, read each document's own file,
    # put the PDF documents through extract_pdf_text and the Markdown
    # documents through strip_front_matter, take the tenant and the access
    # groups from the shared corpus, and record the textSource of each.
    raise NotImplementedError("TODO step 3: read the 40 Kestrel documents")


def load_users() -> list[KestrelUser]:
    """The 10 Kestrel users."""
    # TODO step 4: read ``users.jsonl``.
    raise NotImplementedError("TODO step 4: read the 10 Kestrel users")


def load_questions() -> list[KestrelQuestion]:
    """The 100 labelled Kestrel questions.

    **The reference answer never reaches a model input.** It is read here so
    the acceptance test can prove it is absent from every request body, and
    nowhere else.
    """
    # TODO step 4: read ``questions.jsonl``.
    raise NotImplementedError("TODO step 4: read the 100 labelled questions")


def load_acl_cases() -> list[AclCase]:
    """The 400 access-control cases."""
    # TODO step 4: read ``acl_cases.jsonl``.
    raise NotImplementedError("TODO step 4: read the 400 access-control cases")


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
