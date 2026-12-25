"""Project C's top-level acceptance test.

``projects/c-docs-qa/tests/test_acceptance.py`` is the suite ``uv run project C``
runs: it loads the **starter** or the **solution**, whichever the runner picks.
This file is the other half of the plan's file list, and it has a different
job.

## What this file is for

It is a **self-contained** runner: it imports the reference solution directly,
so it needs no ``BOOK_TARGET`` and no runner. It answers one question the plan
asks about the finished project rather than about the student's work:

- the eight backend acceptance tests are named exactly as the plan names them,
  and each of them is present in the project suite;
- the two browser-facing tests, ``test_accessibility`` and ``test_responsive``,
  are proved by ``tools/site-tests/tests/project-c.spec.ts``, and this file
  checks that the spec really carries them.

So the file is the plan's checklist, made executable: if a test is renamed or
dropped, this file fails.

It runs offline. Nothing here calls the network, and the socket is replaced
with a tripwire for the whole module.
"""

from __future__ import annotations

import importlib.util
import socket
import sys
from collections.abc import Iterator
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

# code/py/projects/c-docs-qa-acceptance.test.py -> code/py is two levels up.
CODE = Path(__file__).resolve().parents[1]
PROJECTS = Path(__file__).resolve().parent
SOLUTION = PROJECTS / "c-docs-qa" / "solution"
PROJECT_SUITE = PROJECTS / "c-docs-qa" / "tests" / "test_acceptance.py"
SITE_SPEC = (
    Path(__file__).resolve().parents[3]
    / "tools"
    / "site-tests"
    / "tests"
    / "project-c.spec.ts"
)


def _load(name: str) -> ModuleType:
    """Import a module from the reference solution folder."""
    path = SOLUTION / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"_projc_{name}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


# The shared layers live under code/py, so they import by name.
if str(CODE) not in sys.path:
    sys.path.insert(0, str(CODE))
# Lab 07's reference provider layer.
_LAB07 = CODE / "labs" / "07" / "solution"
if str(_LAB07) not in sys.path:
    sys.path.insert(0, str(_LAB07))
# The solution folder, so the solution's own `from documents import ...` works.
if str(SOLUTION) not in sys.path:
    sys.path.insert(0, str(SOLUTION))

documents_module = _load("documents")
provider_module = _load("provider")
service_module = _load("service")

load_documents = documents_module.load_documents
load_users = documents_module.load_users
load_questions = documents_module.load_questions
load_acl_cases = documents_module.load_acl_cases
extract_pdf_text = documents_module.extract_pdf_text
PDF_DOCUMENT_IDS = documents_module.PDF_DOCUMENT_IDS

RecordedProvider = provider_module.RecordedProvider
RECORDINGS = provider_module.RECORDINGS

DocsQaService = service_module.DocsQaService
DocsQaError = service_module.DocsQaError

#: The eight backend acceptance tests, named exactly as the plan names them.
#:
#: The names are the contract between the plan and the suites. The browser
#: tests are the ninth and tenth, and they live in the Playwright spec.
BACKEND_TEST_NAMES = (
    "test_answers_a_question_offline",
    "test_cites_the_relevant_document",
    "test_a_document_the_user_may_not_see_is_never_retrieved",
    "test_every_acl_case_is_honoured",
    "test_the_recommender_suggests_related_articles",
    "test_the_recommender_respects_access_control",
    "test_the_gold_answer_never_reaches_the_model_input",
    "test_offline_mode_works",
)

#: The two browser-facing tests, proved by the Playwright spec.
BROWSER_TEST_NAMES = ("test_accessibility", "test_responsive")


@pytest.fixture(autouse=True)
def _no_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """The network is a tripwire: any real call fails the test."""

    def _refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("the network was called during an offline test")

    monkeypatch.setattr(socket, "socket", _refuse)
    yield


def _user(user_id: str) -> Any:
    user = next((u for u in load_users() if u["id"] == user_id), None)
    assert user is not None, f"no user named {user_id}"
    return user


def _question(question_id: str) -> Any:
    question = next((q for q in load_questions() if q["id"] == question_id), None)
    assert question is not None, f"no question named {question_id}"
    return question


def test_the_project_suite_carries_every_backend_test_the_plan_names() -> None:
    """The project suite must carry the eight names the plan gives."""
    source = PROJECT_SUITE.read_text(encoding="utf-8")
    for name in BACKEND_TEST_NAMES:
        assert name in source, f"the project suite must carry {name}"


def test_the_browser_spec_carries_accessibility_and_responsive() -> None:
    """The Playwright spec must carry the two browser test names."""
    source = SITE_SPEC.read_text(encoding="utf-8")
    for name in BROWSER_TEST_NAMES:
        assert name in source, f"the browser spec must carry {name}"


def test_the_solution_answers_a_recorded_question_with_its_citation() -> None:
    """The solution answers and cites."""
    provider = RecordedProvider()
    service = DocsQaService(provider)
    user = _user("kestrel-platform-reader")
    question = _question("KES-QUESTION-001")

    result = service.answer(question["text"], user)

    assert "Relay delivers webhooks" in result["answer"]
    assert result["citations"][0]["documentId"] == "KES-DOC-001"
    assert result["citations"][0]["chunkId"] == "KES-DOC-001-0"


def test_the_solution_never_puts_a_denied_document_in_the_request() -> None:
    """The denied document never reaches the request."""
    provider = RecordedProvider()
    service = DocsQaService(provider)
    # A platform reader asks a question whose answer is in a security document.
    reader = _user("kestrel-platform-reader")
    question = _question("KES-QUESTION-067")

    service.answer(question["text"], reader)

    assert len(provider.requests) == 1
    assert "KES-DOC-035" not in repr(provider.requests)


def test_the_solution_asks_no_model_for_a_reader_who_may_read_nothing() -> None:
    """Nothing was retrieved, so the service says so itself."""
    provider = RecordedProvider()
    service = DocsQaService(provider)
    guest = _user("kestrel-platform-guest")
    question = _question("KES-QUESTION-001")

    result = service.answer(question["text"], guest)

    assert result["answer"] == service_module.NO_ANSWER
    assert result["citations"] == []
    assert provider.requests == []


def test_the_solution_honours_every_access_control_case() -> None:
    """All 400 access-control cases pass."""
    service = DocsQaService(RecordedProvider())
    users = {user["id"]: user for user in load_users()}
    documents = {document["id"]: document for document in load_documents()}
    cases = load_acl_cases()
    assert len(cases) == 400

    for acl_case in cases:
        user = users[acl_case["userId"]]
        document = documents[acl_case["docId"]]
        assert service.may_read(user, document) == acl_case["expectedAllow"], (
            f"{acl_case['id']}: {acl_case['reason']} for "
            f"{acl_case['userId']} on {acl_case['docId']}"
        )


def test_the_solution_reads_both_the_markdown_documents_and_the_pdfs() -> None:
    """The corpus is read from disk, in both formats."""
    documents = load_documents()
    assert len(documents) == 40
    assert len(PDF_DOCUMENT_IDS) > 0
    for document_id in PDF_DOCUMENT_IDS:
        document = next(d for d in documents if d["id"] == document_id)
        assert document["textSource"] == "pdf"
        assert len(document["text"]) > 200
    assert "Hello PDF" in extract_pdf_text(
        b"%PDF-1.4\n1 0 obj\n<< /Length 24 >>\nstream\n"
        b"BT (Hello PDF) Tj ET\nendstream\nendobj\n"
    )


def test_the_recorded_provider_refuses_a_question_it_was_not_given() -> None:
    """An unknown question is refused, not guessed."""
    provider = RecordedProvider()
    service = DocsQaService(provider)
    user = _user("kestrel-platform-reader")
    with pytest.raises(DocsQaError, match="no recording"):
        service.answer("A question nobody recorded", user)
    assert len(RECORDINGS) > 0
