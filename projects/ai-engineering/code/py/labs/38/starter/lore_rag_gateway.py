"""Lab 38 Starter: Multi-Tenant Access-Filtered RAG Gateway with Streaming Citations.

Complete the TODO sections to pass all checkpoints.
"""

from dataclasses import dataclass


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
        # TODO: Filter documents strictly by user.team_id and matching user.access_groups
        return []

    def cosine_similarity(self, a: list[float], b: list[float]) -> float:
        # TODO: Compute cosine similarity between vectors a and b
        return 0.0

    def rank_documents(
        self, user: UserContext, query_embedding: list[float], top_k: int = 3
    ) -> list[RankedDocument]:
        # TODO: Filter accessible documents, score by cosine similarity, and return top_k
        return []

    def generate_stream_events(
        self, query: str, ranked_docs: list[RankedDocument]
    ) -> list[StreamEvent]:
        # TODO: Generate sequence of delta, citation, and finish SSE events
        return []
