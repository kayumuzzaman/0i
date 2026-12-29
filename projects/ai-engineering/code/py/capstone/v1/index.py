# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v1 = v0 + access-filtered retrieval and citations (Python track)."""

from __future__ import annotations

import re
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.retrieval import ScoredId, apply_access_filter

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(0)

# Inherited surface: names are bound here so this module is self-contained for callers.
LoreAuthManager = _P.LoreAuthManager
LoreStreamingChat = _P.LoreStreamingChat
UserSession = _P.UserSession
StreamEvent = _P.StreamEvent
ProviderRequest = _P.ProviderRequest
ProviderResponse = _P.ProviderResponse
RecordedProvider = _P.RecordedProvider
ProviderFixtureMissingError = _P.ProviderFixtureMissingError
AccessDeniedError = _P.AccessDeniedError
HeldBackError = _P.HeldBackError
JSONResponseError = _P.JSONResponseError
ChatContextInput = _P.ChatContextInput
ChatContext = _P.ChatContext
PreparedAnswer = _P.PreparedAnswer
LoreService = _P.LoreService
BASE_CAPABILITIES = _P.BASE_CAPABILITIES
BASE_SCOPES = _P.BASE_SCOPES
ACCESS = _P.ACCESS
provider_key = _P.provider_key
owner_key = _P.owner_key
require_scope = _P.require_scope
start_server = _P.start_server

VERSION = "v1"
V1_CAPABILITIES = ["rag.access-filtered", "rag.citations"]


@dataclass
class KnowledgeDocument:
    id: str
    tenant_id: str
    title: str
    content: str
    confidentiality: str = "internal"
    required_group: str | None = None


@dataclass(frozen=True)
class RetrievalResult:
    doc_id: str
    title: str
    snippet: str
    score: float


@dataclass(frozen=True)
class GroundedCitation:
    marker: str
    doc_id: str
    title: str


@dataclass(frozen=True)
class GroundedAnswer:
    answer: str
    citations: list[GroundedCitation]


class LoreKnowledgeRetriever:
    def __init__(self) -> None:
        # By tenant and id, so that posting a document again replaces it. A second copy would
        # keep an old public version searchable after you restrict the document.
        self._docs: dict[tuple[str, str], KnowledgeDocument] = {}

    def add_document(self, doc: KnowledgeDocument) -> None:
        self._docs[doc.tenant_id, doc.id] = doc

    def all(self) -> list[KnowledgeDocument]:
        return list(self._docs.values())

    def retrieve(
        self, query: str, tenant_id: str, user_groups: list[str], top_k: int = 3
    ) -> list[RetrievalResult]:
        q_words: list[str] = re.findall(r"\w+", query.lower())
        candidates: list[ScoredId] = []
        for doc in self._docs.values():
            if doc.tenant_id != tenant_id:
                continue
            if doc.confidentiality == "restricted" and not doc.required_group:
                continue
            d_words: list[str] = re.findall(r"\w+", doc.content.lower())
            matches = sum(1 for word in q_words if word in d_words)
            if matches == 0:
                continue
            candidates.append(
                ScoredId(
                    id=doc.id,
                    score=matches / max(1, len(q_words)),
                    tenantId=doc.tenant_id,
                    accessGroups=[doc.required_group]
                    if doc.required_group
                    else ["tenant"],
                )
            )
        # Best first; a stable sort keeps the order the documents were added on a tie.
        candidates.sort(key=lambda c: -c["score"])
        allowed = apply_access_filter(
            candidates, [*user_groups, "tenant"], {"tenantId": tenant_id}
        )
        found = [self._docs[tenant_id, c["id"]] for c in allowed[:top_k]]
        return [
            RetrievalResult(
                doc_id=doc.id, title=doc.title, snippet=doc.content[:150], score=c["score"]
            )
            for doc, c in zip(found, allowed)
        ]

    def synthesize_with_citations(
        self, retrieved: list[RetrievalResult]
    ) -> GroundedAnswer:
        if not retrieved:
            return GroundedAnswer(
                answer="No authorised documentation matched the query.", citations=[]
            )
        return GroundedAnswer(
            answer="\n".join(
                f"{r.snippet} [^{i + 1}]" for i, r in enumerate(retrieved)
            ),
            citations=[
                GroundedCitation(marker=f"[^{i + 1}]", doc_id=r.doc_id, title=r.title)
                for i, r in enumerate(retrieved)
            ],
        )


def retriever_of(service: LoreService) -> LoreKnowledgeRetriever:
    return service.state["retriever"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V1_CAPABILITIES)
    service.scopes.append("docs:write")
    service.state["retriever"] = LoreKnowledgeRetriever()

    def chat_context(input: ChatContextInput) -> ChatContext:
        results = retriever_of(service).retrieve(
            input.prompt, input.tenant_id, input.session.access_groups
        )
        grounded = retriever_of(service).synthesize_with_citations(results)
        return ChatContext(
            context=grounded.answer if results else None,
            citations=[
                {"marker": c.marker, "docId": c.doc_id, "title": c.title}
                for c in grounded.citations
            ],
        )

    service.chat_context = chat_context
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/documents")
        async def add_document(request: Request):
            try:
                session = require_scope(svc, "docs:write")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            doc = await _json(request)
            if not doc.get("id") or not doc.get("tenantId") or not doc.get("content"):
                return JSONResponse(
                    {"error": "id, tenantId and content are required"}, 400
                )
            try:
                svc.assert_tenant(session, doc["tenantId"])
            except AccessDeniedError as error:
                return _deny(error)
            retriever_of(svc).add_document(
                KnowledgeDocument(
                    id=doc["id"],
                    tenant_id=doc["tenantId"],
                    title=doc.get("title", ""),
                    content=doc["content"],
                    confidentiality=doc.get("confidentiality", "internal"),
                    required_group=doc.get("requiredGroup"),
                )
            )
            return JSONResponse({"stored": doc["id"], "tenantId": doc["tenantId"]}, 201)

        @app.get("/documents")
        def list_documents(request: Request, tenantId: str | None = None):
            try:
                session = require_scope(svc, "docs:write")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            tenant = tenantId or session.tenant_id
            if tenant != session.tenant_id:
                return JSONResponse({"error": ACCESS["denied"]}, 403)
            return {
                "documents": [
                    {
                        "id": d.id,
                        "title": d.title,
                        "requiredGroup": d.required_group,
                    }
                    for d in retriever_of(svc).all()
                    if d.tenant_id == tenant
                ]
            }

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


# The inherited module remains the single owner of these HTTP helpers.
_json = _P._json
_deny = _P._deny
