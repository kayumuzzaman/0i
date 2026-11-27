"""Exercise 34.1 Solution: Semantic & Exact Prompt Cache."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class CachedItem:
    prompt: str
    response: str
    tokens: int
    cost_saved_usd: float
    timestamp_ms: int
    embedding: list[float] | None = None
    tenant_id: str = ""
    acl_scope: str = ""


@dataclass
class CacheLookupResult:
    item: CachedItem
    similarity: float
    exact: bool


from shared.retrieval import cosineSimilarity as _shared_cosine_similarity


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Cosine similarity, delegated to the shared retrieval layer.

    The local length/zero-vector guard is preserved so callers keep the same
    behaviour; the arithmetic lives in ``shared.retrieval``.
    """
    if len(a) != len(b) or len(a) == 0:
        return 0.0
    return _shared_cosine_similarity(a, b)


class SemanticPromptCache:
    def __init__(
        self,
        similarity_threshold: float = 0.88,
        ttl_ms: int = 60_000,
    ) -> None:
        self.similarity_threshold = similarity_threshold
        self.ttl_ms = ttl_ms
        self._items: list[CachedItem] = []

    def set(
        self,
        prompt: str,
        response: str,
        tokens: int,
        cost_per_token: float,
        embedding: list[float] | None = None,
        now_ms: int = 0,
        tenant_id: str = "",
        acl_scope: str = "",
    ) -> None:
        self._items.append(
            CachedItem(
                prompt=prompt,
                response=response,
                tokens=tokens,
                cost_saved_usd=tokens * cost_per_token,
                timestamp_ms=now_ms,
                embedding=embedding,
                tenant_id=tenant_id,
                acl_scope=acl_scope,
            )
        )

    def get(
        self,
        prompt: str,
        embedding: list[float] | None = None,
        now_ms: int = 0,
        tenant_id: str = "",
        acl_scope: str = "",
    ) -> CacheLookupResult | None:
        clean = prompt.strip().lower()

        # 1. Exact match check
        for item in reversed(self._items):
            if now_ms - item.timestamp_ms > self.ttl_ms:
                continue
            if item.tenant_id != tenant_id or item.acl_scope != acl_scope:
                continue
            if item.prompt.strip().lower() == clean:
                return CacheLookupResult(item=item, similarity=1.0, exact=True)

        # 2. Semantic match check
        if embedding and len(embedding) > 0:
            best_item: CachedItem | None = None
            highest_sim = -1.0

            for item in reversed(self._items):
                if now_ms - item.timestamp_ms > self.ttl_ms:
                    continue
                if item.tenant_id != tenant_id or item.acl_scope != acl_scope:
                    continue
                if not item.embedding:
                    continue
                sim = cosine_similarity(embedding, item.embedding)
                if sim >= self.similarity_threshold and sim > highest_sim:
                    highest_sim = sim
                    best_item = item

            if best_item is not None and highest_sim >= self.similarity_threshold:
                return CacheLookupResult(
                    item=best_item, similarity=highest_sim, exact=False
                )

        return None
