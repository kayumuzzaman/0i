"""Exercise 34.1 Starter: Semantic & Exact Prompt Cache."""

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


@dataclass
class CacheLookupResult:
    item: CachedItem
    similarity: float
    exact: bool


def cosine_similarity(a: list[float], b: list[float]) -> float:
    # TODO: compute cosine similarity
    return 0.0


class SemanticPromptCache:
    def __init__(
        self,
        similarity_threshold: float = 0.88,
        ttl_ms: int = 60_000,
    ) -> None:
        self.similarity_threshold = similarity_threshold
        self.ttl_ms = ttl_ms

    def set(
        self,
        prompt: str,
        response: str,
        tokens: int,
        cost_per_token: float,
        embedding: list[float] | None = None,
        now_ms: int = 0,
    ) -> None:
        # TODO: store cached item
        pass

    def get(
        self,
        prompt: str,
        embedding: list[float] | None = None,
        now_ms: int = 0,
    ) -> CacheLookupResult | None:
        # TODO: check exact match, then semantic similarity above threshold
        return None
