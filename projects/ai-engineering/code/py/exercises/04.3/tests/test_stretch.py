import math

import pytest

from bookrun.target import load

target = load("index")
causal_self_attention = target.causal_self_attention
train_bpe = target.train_bpe
PATTERN = target.PATTERN

IDENTITY = [[1.0, 0.0], [0.0, 1.0]]
X = [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [2.0, -1.0]]


def test_causal_attention_masks_future():
    weights = causal_self_attention(X, IDENTITY, IDENTITY, IDENTITY)["weights"]
    assert len(weights) == 4
    for i, row in enumerate(weights):
        for j in range(i + 1, len(weights)):
            assert row[j] == 0
        assert abs(sum(row) - 1) <= 1e-9
    assert weights[0][0] == 1


def test_scores_are_scaled_by_root_head_size():
    result = causal_self_attention(X, IDENTITY, IDENTITY, IDENTITY)
    e = math.exp(1 / math.sqrt(2))
    assert math.isclose(result["weights"][1][0], 1 / (1 + e), abs_tol=1e-12)
    assert math.isclose(result["weights"][1][1], e / (1 + e), abs_tol=1e-12)
    assert math.isclose(result["output"][1][0], 1 / (1 + e), abs_tol=1e-12)
    assert math.isclose(result["output"][1][1], e / (1 + e), abs_tol=1e-12)
    assert result["output"][0] == [1, 0]


def test_scale_is_root_head_not_root_model_when_they_differ():
    # model 4, head 1: q = k = [1] then [2], so row 1 scores are 2 and 4.
    wide = [[1.0, 0.0, 0.0, 0.0], [2.0, 0.0, 0.0, 0.0]]
    proj = [[1.0], [0.0], [0.0], [0.0]]
    one = causal_self_attention(wide, proj, proj, proj)
    e2 = math.exp(2)
    assert math.isclose(one["weights"][1][0], 1 / (1 + e2), abs_tol=1e-12)
    assert math.isclose(one["weights"][1][1], e2 / (1 + e2), abs_tol=1e-12)
    assert math.isclose(one["output"][1][0], (1 + 2 * e2) / (1 + e2), abs_tol=1e-12)
    # model 3, head 2: scores are 0 and 4, divided by sqrt(2).
    mid = [[1.0, 0.0, 0.0], [0.0, 2.0, 0.0]]
    pair = [[1.0, 0.0], [0.0, 1.0], [0.0, 0.0]]
    two = causal_self_attention(mid, pair, pair, pair)
    e = math.exp(4 / math.sqrt(2))
    assert math.isclose(two["weights"][1][1], e / (1 + e), abs_tol=1e-12)


def test_rectangular_projections_and_large_scores():
    result = causal_self_attention(
        [[1000.0, 0.0], [1000.0, 1.0]],
        [[1.0], [0.0]],
        [[1.0], [0.0]],
        [[1.0, 2.0, 3.0], [0.0, 0.0, 1.0]],
    )
    assert [len(row) for row in result["output"]] == [3, 3]
    assert all(math.isfinite(v) for row in result["weights"] for v in row)
    assert all(math.isfinite(v) for row in result["output"] for v in row)


def test_attention_rejects_bad_shapes_and_values():
    empty: list[list[float]] = []
    bad_calls: list[tuple[list[list[float]], ...]] = [
        (empty, IDENTITY, IDENTITY, IDENTITY),
        ([[1.0, 0.0], [1.0]], IDENTITY, IDENTITY, IDENTITY),
        ([[float("nan"), 0.0]], IDENTITY, IDENTITY, IDENTITY),
        ([[1.0, 0.0, 0.0]], IDENTITY, IDENTITY, IDENTITY),
        (X, IDENTITY, [[1.0], [0.0]], IDENTITY),
    ]
    for args in bad_calls:
        with pytest.raises(ValueError):
            causal_self_attention(*args)


def test_bpe_merges_most_frequent_pair_and_stops_below_two():
    assert train_bpe("abab ab", PATTERN, 5) == [[97, 98]]
    assert train_bpe("aaaa", PATTERN, 5) == [[97, 97]]


def test_bpe_counts_pairs_within_a_chunk_only():
    # Chunks "ab", ",", "ab", ",", "ab": only (97, 98) occurs inside a chunk.
    assert train_bpe("ab,ab,ab", PATTERN, 5) == [[97, 98]]
    # Chunks "ab", " ab", " ab": (32, 256) forms inside the second chunk.
    assert train_bpe("ab ab ab", PATTERN, 5) == [[97, 98], [32, 256]]


def test_bpe_tie_break():
    assert train_bpe("abcd abcd", PATTERN, 10) == [[97, 98], [99, 100], [256, 257]]


def test_bpe_merge_limit():
    assert train_bpe("abcd abcd", PATTERN, 2) == [[97, 98], [99, 100]]
    assert train_bpe("abcd abcd", PATTERN, 0) == []
    assert train_bpe("", PATTERN, 3) == []


def test_bpe_trains_on_utf8_bytes():
    merges = train_bpe("日本 日本", PATTERN, 10)
    assert merges
    assert all(0 <= i < 256 for i in merges[0])


def test_bpe_rejects_invalid_merge_count():
    for bad in [-1, 1.5, float("nan"), True]:
        with pytest.raises(ValueError):
            train_bpe("ab ab", PATTERN, bad)
