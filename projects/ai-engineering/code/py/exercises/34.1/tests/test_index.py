"""Tests for Exercise 34.1: Semantic and Exact Prompt Cache."""

from __future__ import annotations

import math

from bookrun.target import load

ex_mod = load("index")


def test_cosine_similarity() -> None:
    v1 = [1.0, 0.0, 0.0]
    v2 = [1.0, 0.0, 0.0]
    v3 = [0.0, 1.0, 0.0]
    assert math.isclose(ex_mod.cosine_similarity(v1, v2), 1.0)
    assert math.isclose(ex_mod.cosine_similarity(v1, v3), 0.0)


def test_exact_match_priority() -> None:
    cache = ex_mod.SemanticPromptCache(0.85, 10_000)
    cache.set(
        "What is rate limiting?",
        "Rate limiting restricts request frequency.",
        80,
        0.00001,
        [0.9, 0.1, 0.0],
        100,
    )

    result = cache.get("What is rate limiting?", [0.1, 0.9, 0.0], 200)
    assert result is not None
    assert result.exact is True
    assert math.isclose(result.similarity, 1.0)
    assert "Rate limiting restricts" in result.item.response


def test_semantic_match_above_threshold() -> None:
    cache = ex_mod.SemanticPromptCache(0.85, 10_000)
    cache.set(
        "How do I cancel my subscription?",
        "Go to settings and click billing.",
        100,
        0.00001,
        [0.8, 0.6, 0.0],
        100,
    )

    hit = cache.get(
        "I want to terminate my account plan", [0.8, 0.58, 0.0], 300
    )
    assert hit is not None
    assert hit.exact is False
    assert hit.similarity > 0.95
    assert "settings and click billing" in hit.item.response

    miss = cache.get("What is python syntax?", [0.0, 0.0, 1.0], 300)
    assert miss is None


def test_ttl_expiration() -> None:
    cache = ex_mod.SemanticPromptCache(0.85, 500)
    cache.set("Hello", "Hi!", 20, 0.00001, [1.0, 0.0, 0.0], 1000)
    assert cache.get("Hello", None, 1400) is not None
    assert cache.get("Hello", None, 1600) is None


def test_cache_is_scoped_by_tenant_and_acl():
    """A cached answer for one tenant/ACL must never be returned to another."""
    cache = ex_mod.SemanticPromptCache()
    cache.set("What is our Q3 revenue?", "10m", 100, 0.01,
              tenant_id="tenant-a", acl_scope="finance")
    # Same prompt, different tenant / different ACL: must miss.
    assert cache.get("What is our Q3 revenue?", tenant_id="tenant-b", acl_scope="finance") is None
    assert cache.get("What is our Q3 revenue?", tenant_id="tenant-a", acl_scope="public") is None
    # Same scope: must hit.
    hit = cache.get("What is our Q3 revenue?", tenant_id="tenant-a", acl_scope="finance")
    assert hit is not None and hit.item.response == "10m"
