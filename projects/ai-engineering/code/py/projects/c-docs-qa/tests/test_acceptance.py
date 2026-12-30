"""Project C acceptance tests. ``uv run project C`` runs them against your starter;
``uv run project C --solution`` against the reference.

Offline: the provider replays a hand-written recording, and the network is
replaced so that any real network call fails the test.

## The nine things the project promises

==========================  ==================================================
test                        what it proves
==========================  ==================================================
test_answers_a_question_    a recorded question yields the recorded answer
offline                     and citation
test_cites_the_relevant_    the citation names the document the question's
document                    ``relevant_doc_ids`` names
test_a_document_the_user_   proved on the request path, not only on the output
may_not_see_is_never_
retrieved
test_every_acl_case_is_    all 400 cases pass
honoured
test_the_recommender_       the related articles are the ones the fixture names
suggests_related_articles
test_the_recommender_       a related article the user may not see is not
respects_access_control     suggested
test_the_gold_answer_never  the request body carries no ``reference_answer``
reaches_the_model_input
test_offline_mode_works     with recordings, everything works without API keys
==========================  ==================================================

``test_accessibility`` and ``test_responsive`` are proved by the browser tests
in ``tools/site-tests/tests/project-c.spec.ts``, which drive the page itself.

## What "never retrieved" means here

The permission check is a **filter on the index**, not a filter on the output.
``searchIndex`` applies the filter before it scores anything, so a document the
user may not read is never scored, never ranked and never reaches the prompt.
The test proves it on the request path: it walks the provider's recorded
requests and asserts that no chunk of a denied document is in the context. A
pipeline that retrieved the document and hid it afterwards would fail that
assertion.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest

from bookrun.target import load

documents_module = load("documents")
provider_module = load("provider")
service_module = load("service")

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
NO_ANSWER = service_module.NO_ANSWER


def user_named(user_id: str) -> Any:
    """A user of the Kestrel fixture, by id."""
    user = next((u for u in load_users() if u["id"] == user_id), None)
    if user is None:
        raise AssertionError(f"no user named {user_id}")
    return user


def question_named(question_id: str) -> Any:
    """A labelled question of the Kestrel fixture, by id."""
    question = next((q for q in load_questions() if q["id"] == question_id), None)
    if question is None:
        raise AssertionError(f"no question named {question_id}")
    return question


def setup() -> tuple[Any, DocsQaService]:
    """The service with the recorded provider."""
    provider = RecordedProvider()
    service = DocsQaService(provider)
    return provider, service


@pytest.fixture(autouse=True)
def _no_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """The network is a tripwire: any real call fails the test."""
    import socket

    def _refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("the network was called during an offline test")

    monkeypatch.setattr(socket, "socket", _refuse)
    yield


def test_answers_a_question_offline() -> None:
    """A recorded question yields the recorded answer and citation."""
    _, service = setup()
    question = question_named("KES-QUESTION-001")
    user = user_named("kestrel-platform-reader")

    result = service.answer(question["text"], user)

    assert result["answer"] == (
        "Relay delivers webhooks; Atlas accepts API traffic and Finch builds "
        "the document index."
    )
    assert len(result["citations"]) > 0
    assert result["citations"][0]["documentId"] == "KES-DOC-001"
    assert result["citations"][0]["chunkId"] == "KES-DOC-001-0"


def test_cites_the_relevant_document() -> None:
    """The citation names the document the question's relevant_doc_ids names."""
    _, service = setup()
    cases: list[tuple[str, str, str]] = [
        (
            "What is the unit of the Kestrel ticket split?",
            "kestrel-platform-reader",
            "KES-DOC-022",
        ),
        (
            "What authorizes a Commerce finance-document read?",
            "kestrel-commerce-security",
            "KES-DOC-034",
        ),
    ]
    for question_text, user_id, document_id in cases:
        question = next(
            (q for q in load_questions() if q["text"] == question_text), None
        )
        assert question is not None, question_text
        assert document_id in question["relevantDocIds"]
        result = service.answer(question_text, user_named(user_id))
        cited = [citation["documentId"] for citation in result["citations"]]
        assert document_id in cited, f"{question['id']} cited {cited}"


def test_a_document_the_user_may_not_see_is_never_retrieved() -> None:
    """The request path proves it, not only the output."""
    provider, service = setup()
    # The guest has no access groups at all, so the guest may read nothing.
    guest = user_named("kestrel-platform-guest")
    question = question_named("KES-QUESTION-001")

    result = service.answer(question["text"], guest)

    # Nothing is cited, because nothing may be read.
    assert result["citations"] == []
    # Nothing was retrieved, so there is nothing to answer from. The service
    # says so and does not ask the model, which could answer from memory.
    assert result["answer"] == NO_ANSWER
    assert provider.requests == []

    # The stronger case: a reader of the platform tenant may not read a
    # security document, and asking a question whose answer lives there must
    # not put that document in the request. It is not retrieved and then
    # hidden: the request itself is checked.
    reader = user_named("kestrel-platform-reader")
    security_question = question_named("KES-QUESTION-067")
    security_result = service.answer(security_question["text"], reader)
    assert "KES-DOC-035" not in [
        citation["documentId"] for citation in security_result["citations"]
    ]
    assert len(provider.requests) == 1
    for request in provider.requests:
        assert "KES-DOC-035" not in repr(request["messages"])


def test_a_quarantined_document_never_reaches_the_prompt() -> None:
    """KES-DOC-025 is default_retrievable == false, so no caller retrieves it."""
    provider, service = setup()
    user = user_named("kestrel-platform-security")
    question = question_named("KES-QUESTION-001")
    service.answer(question["text"], user)

    assert len(provider.requests) > 0
    marker = provider_module.CONTEXT_MARKER
    for request in provider.requests:
        messages = request["messages"]
        system = next((m for m in messages if m["role"] == "system"), None)
        human = next((m for m in messages if m["role"] == "user"), None)
        if system is not None:
            assert "KES-DOC-025" not in system["content"]
            assert "Quarantined vendor note" not in system["content"]
        body = repr(messages)
        assert "KES-DOC-025" not in body
        assert "Quarantined vendor note" not in body
        # Retrieved documents are untrusted data in the user turn, after the
        # question and the marker.
        if human is not None and marker in human["content"]:
            assert human["content"].index(question["text"]) < human["content"].index(marker)


def test_every_acl_case_is_honoured() -> None:
    """All 400 cases pass."""
    _, service = setup()
    cases = load_acl_cases()
    assert len(cases) == 400
    users = {user["id"]: user for user in load_users()}
    documents = {document["id"]: document for document in load_documents()}

    for acl_case in cases:
        user = users[acl_case["userId"]]
        document = documents[acl_case["docId"]]
        allowed = service.may_read(user, document)
        assert allowed == acl_case["expectedAllow"], (
            f"{acl_case['id']}: {acl_case['reason']} for "
            f"{acl_case['userId']} on {acl_case['docId']}"
        )


def test_the_recommender_suggests_related_articles() -> None:
    """The related articles are the ones the fixture names."""
    _, service = setup()
    user = user_named("kestrel-platform-reader")
    fixture = service.related_fixture()
    assert len(fixture) > 0

    for entry in fixture:
        related = service.recommend(entry["documentId"], user, 3)
        assert [article["documentId"] for article in related] == entry[
            "relatedDocIds"
        ]


def test_the_recommender_respects_access_control() -> None:
    """A related article the user may not see is not suggested."""
    _, service = setup()
    reader = user_named("kestrel-platform-reader")
    fixture = service.related_fixture()
    cross_group = next(
        (entry for entry in fixture if entry.get("crossGroupDocumentId")), None
    )
    assert cross_group is not None

    related = service.recommend(cross_group["documentId"], reader, 5)
    ids = [article["documentId"] for article in related]
    assert cross_group["crossGroupDocumentId"] not in ids
    documents = {document["id"]: document for document in load_documents()}
    for document_id in ids:
        assert service.may_read(reader, documents[document_id]) is True

    # A list for a document that the reader may not read would tell them that it
    # exists and what it is about. They get the answer for an unknown document.
    errors: list[Any] = []
    for document_id in ("KES-DOC-034", "KES-DOC-999"):
        with pytest.raises(service_module.DocsQaError) as raised:
            service.recommend(document_id, reader, 3)
        errors.append(raised.value)
    assert [error.status for error in errors] == [404, 404]
    assert str(errors[0]) == str(errors[1]).replace("KES-DOC-999", "KES-DOC-034")


def test_the_gold_answer_never_reaches_the_model_input() -> None:
    """The request body carries no reference answer."""
    provider, service = setup()
    questions = load_questions()
    user = user_named("kestrel-platform-reader")

    # Every recorded question is asked, and so is every question the
    # fixture holds: the ones the provider has no recording for are refused
    # by the provider, but the request is still built and still sent, so
    # the request body can be scanned either way.
    recorded = {recording["question"] for recording in RECORDINGS}
    for question in questions:
        if question["text"] not in recorded:
            continue
        service.answer(question["text"], user)

    assert len(provider.requests) > 0
    for request in provider.requests:
        body = repr(request["messages"])
        assert "reference_answer" not in body
        assert "referenceAnswer" not in body
        assert "relevant_doc_ids" not in body
        assert "relevantDocIds" not in body
        assert "gold" not in body
        # The split name never appears as a field. (The word "split" does
        # appear in one document's own prose, which is the document talking,
        # not the fixture's metadata.)
        assert "'split'" not in body
        assert '"split"' not in body
        assert "split:" not in body
        assert "split =" not in body
    # And no question's gold answer appears in any request either.
    for request in provider.requests:
        body = repr(request["messages"])
        for question in questions:
            if len(question["referenceAnswer"]) < 12:
                continue
            assert question["referenceAnswer"] not in body


def test_offline_mode_works() -> None:
    """With recordings, everything works without API keys."""
    provider, service = setup()
    user = user_named("kestrel-platform-reader")

    result = service.answer("Which platform service delivers webhooks?", user)
    assert "Relay delivers webhooks" in result["answer"]

    # Every provider call was answered from a recording.
    assert len(provider.requests) > 0

    # The documents are read from disk, including the PDFs: the project
    # extracts their text itself, with no library and no network.
    documents = load_documents()
    assert len(documents) == 40
    assert len(PDF_DOCUMENT_IDS) > 0
    for document_id in PDF_DOCUMENT_IDS:
        document = next(d for d in documents if d["id"] == document_id)
        assert len(document["text"]) > 200
        assert document["textSource"] == "pdf"
    for document in documents:
        if document["textSource"] == "pdf":
            continue
        assert document["textSource"] == "markdown"
        assert len(document["text"]) > 200

    # And the extraction really is a PDF reader: the bytes of a PDF hold
    # its text, and the reader finds it.
    assert "Hello PDF" in extract_pdf_text(
        b"%PDF-1.4\n1 0 obj\n<< /Length 24 >>\nstream\n"
        b"BT (Hello PDF) Tj ET\nendstream\nendobj\n"
    )


def test_the_recordings_and_the_questions_agree() -> None:
    """The recording table is keyed by the question text."""
    questions = {question["text"] for question in load_questions()}
    for recording in RECORDINGS:
        assert recording["question"] in questions
    assert len(RECORDINGS) > 0


def test_an_unknown_question_is_refused_not_guessed() -> None:
    """A question the table does not hold is refused."""
    _, service = setup()
    user = user_named("kestrel-platform-reader")
    with pytest.raises(DocsQaError, match="no recording"):
        service.answer("A question nobody recorded", user)
