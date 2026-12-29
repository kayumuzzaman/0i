"""Lab 38 Solution: Multi-Tenant Access-Filtered RAG Gateway with Streaming Citations."""

import json
import math
from dataclasses import dataclass

from shared.live import chat_text, live_provider


@dataclass
class UserContext:
    user_id: str
    team_id: str
    roles: list[str]
    access_groups: list[str]


@dataclass
class KnowledgeDocument:
    id: str
    team_id: str
    access_groups: list[str]
    title: str
    text: str
    embedding: list[float]


@dataclass
class RankedDocument:
    doc: KnowledgeDocument
    score: float


@dataclass
class StreamEvent:
    id: int
    event: str
    data: str


class LoreRagGateway:
    def __init__(self) -> None:
        self.docs: list[KnowledgeDocument] = []

    def add_document(self, doc: KnowledgeDocument) -> None:
        self.docs.append(doc)

    def filter_documents_for_user(self, user: UserContext) -> list[KnowledgeDocument]:
        return [
            d
            for d in self.docs
            if d.team_id == user.team_id
            and any(g in user.access_groups for g in d.access_groups)
        ]

    def cosine_similarity(self, a: list[float], b: list[float]) -> float:
        dot = sum(x * y for x, y in zip(a, b))
        norm_a = sum(x * x for x in a)
        norm_b = sum(y * y for y in b)
        if norm_a == 0 or norm_b == 0:
            return 0.0
        return dot / (math.sqrt(norm_a) * math.sqrt(norm_b))

    def rank_documents(
        self, user: UserContext, query_embedding: list[float], top_k: int = 3
    ) -> list[RankedDocument]:
        accessible = self.filter_documents_for_user(user)
        scored = [
            RankedDocument(doc=doc, score=self.cosine_similarity(query_embedding, doc.embedding))
            for doc in accessible
        ]
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def generate_stream_events(
        self, query: str, ranked_docs: list[RankedDocument]
    ) -> list[StreamEvent]:
        events: list[StreamEvent] = []
        event_id = 1

        events.append(
            StreamEvent(
                id=event_id,
                event="delta",
                data=json.dumps({"text": "Based on internal knowledge:\n"}),
            )
        )
        event_id += 1

        live = live_provider()
        if live is not None:
            # LIVE=1: the answer text comes from a local model given only the
            # documents this user may read (shared.live); citations stay below.
            context = "\n\n".join(f"[{i.doc.id}] {i.doc.title}: {i.doc.text}" for i in ranked_docs)
            answer = chat_text(
                live, query, "Answer using only these documents, citing their ids:\n\n" + context
            )
            events.append(StreamEvent(id=event_id, event="delta", data=json.dumps({"text": answer})))
            event_id += 1
        for item in ranked_docs:
            if live is None:
                events.append(
                    StreamEvent(
                        id=event_id,
                        event="delta",
                        data=json.dumps({"text": f"From {item.doc.title}: {item.doc.text[:40]}... "}),
                    )
                )
                event_id += 1
            events.append(
                StreamEvent(
                    id=event_id,
                    event="citation",
                    data=json.dumps(
                        {
                            "docId": item.doc.id,
                            "title": item.doc.title,
                            "score": round(item.score, 3),
                        }
                    ),
                )
            )
            event_id += 1

        events.append(
            StreamEvent(
                id=event_id,
                event="finish",
                data=json.dumps({"reason": "completed", "citationsCount": len(ranked_docs)}),
            )
        )

        return events
