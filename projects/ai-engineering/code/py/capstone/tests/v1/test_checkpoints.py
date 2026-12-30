# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v1 = v0 + access-filtered retrieval."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from capstone.tests._harness import TENANT, auth, capabilities, frames, prepare

v1 = load("index")

DOCS = [
    {
        "id": "doc_public",
        "tenantId": TENANT,
        "title": "Runbook",
        "content": "Restart the pager service after a deploy.",
        "confidentiality": "public",
    },
    {
        "id": "doc_secret",
        "tenantId": TENANT,
        "title": "Incident notes",
        "content": "Restart the pager service using the root credential.",
        "requiredGroup": "incidents",
        "confidentiality": "restricted",
    },
    {
        "id": "doc_other",
        "tenantId": "another-tenant",
        "title": "Foreign runbook",
        "content": "Restart the pager service in a foreign tenant.",
        "confidentiality": "public",
    },
]


def setup(service: Any) -> None:
    for doc in DOCS:
        service.state["retriever"].add_document(
            v1.KnowledgeDocument(
                id=doc["id"],
                tenant_id=doc["tenantId"],
                title=doc["title"],
                content=doc["content"],
                confidentiality=doc["confidentiality"],
                required_group=doc.get("requiredGroup"),
            )
        )


def test_capabilities_are_cumulative() -> None:
    prepared = prepare(v1, prompt="x", tokens=["y"])
    assert {
        "http.sse",
        "auth.scoped-sessions",
        "rag.access-filtered",
        "rag.citations",
    }.issubset(set(capabilities(prepared.client)))


def test_only_authorised_context_reaches_the_provider() -> None:
    prepared = prepare(v1, prompt="restart", tokens=["Use", " runbook"], setup=setup)
    sent = prepared.request.messages[-1]["content"]
    assert "Restart the pager service" in sent
    assert "root credential" not in sent
    assert "Foreign runbook" not in sent
    res = prepared.client.post(
        "/chat", headers=auth(prepared.token), json={"prompt": "restart"}
    )
    assert res.status_code == 200
    parsed = frames(res.text)
    citation = next(f for f in parsed if f["event"] == "citation")
    assert citation["data"]["docId"] == "doc_public"
    assert (
        "".join(f["data"]["token"] for f in parsed if f["event"] == "token")
        == "Use runbook"
    )


def test_document_writes_require_scope() -> None:
    prepared = prepare(
        v1, prompt="x", tokens=["y"], scopes=["chat:read", "events:read"]
    )
    res = prepared.client.post("/documents", headers=auth(prepared.token), json=DOCS[0])
    assert res.status_code == 403


def test_mutation_granting_the_group_changes_the_provider_request() -> None:
    narrow = prepare(v1, prompt="restart", tokens=["ok"], setup=setup)
    wide = prepare(
        v1,
        prompt="restart",
        tokens=["ok"],
        access_groups=["tenant", "sre", "incidents"],
        setup=setup,
    )
    assert "root credential" not in narrow.request.messages[-1]["content"]
    assert "root credential" in wide.request.messages[-1]["content"]
    assert wide.key != narrow.key
    denied = wide.client.post(
        "/chat", headers=auth(narrow.token), json={"prompt": "restart"}
    )
    assert denied.status_code == 502


def test_the_best_match_comes_first_not_the_first_document_added() -> None:
    retriever = v1.LoreKnowledgeRetriever()
    for doc_id, content in (
        ("doc_weak", "restart notes"),
        ("doc_strong", "restart the pager service"),
    ):
        retriever.add_document(
            v1.KnowledgeDocument(doc_id, TENANT, doc_id, content, "public")
        )
    found = retriever.retrieve("restart the pager", TENANT, ["sre"], 1)
    assert [r.doc_id for r in found] == ["doc_strong"]


def test_a_document_posted_again_replaces_the_old_one() -> None:
    retriever = v1.LoreKnowledgeRetriever()

    def post(tenant: str, content: str, group: str | None) -> None:
        level = "restricted" if group else "public"
        retriever.add_document(v1.KnowledgeDocument("d1", tenant, content, content, level, group))

    post("another-tenant", "restart notes of a neighbour", None)
    post(TENANT, "restart notes", None)
    post(TENANT, "secret restart plan", "hr")

    # The old public copy is gone, and nothing of the restricted one shows.
    assert retriever.retrieve("restart notes", TENANT, ["sre"]) == []
    assert [r.title for r in retriever.retrieve("restart notes", TENANT, ["hr"])] == ["secret restart plan"]
    # The same id in another tenant is another document.
    assert len(retriever.retrieve("restart notes", "another-tenant", [])) == 1


def test_accented_words_are_whole_words() -> None:
    retriever = v1.LoreKnowledgeRetriever()
    # Split at the accent, "café" would be "caf" and match the first document.
    for doc_id, content in (("a", "caf opening"), ("b", "café opening hours")):
        retriever.add_document(v1.KnowledgeDocument(doc_id, TENANT, doc_id, content, "public"))
    found = retriever.retrieve("café", TENANT, [])
    assert [(r.doc_id, r.score) for r in found] == [("b", 1.0)]
