"""Stretch exercise 04.3: causal self-attention and a tiny BPE trainer.

A matrix is a list of equal-length rows, shape [rows][columns], as in the Appendix D
tensor primer; PyTorch would hold the same numbers in a 2-D tensor.
"""

import itertools
import math
import re
from typing import TypedDict

type Matrix = list[list[float]]


class Attention(TypedDict):
    weights: Matrix
    output: Matrix


# The chapter's pre-tokenizer pattern (the same one the shipped vocabulary uses).
PATTERN = (
    "[ ]?[A-Za-z]{1,16}|[ ]?[0-9]{1,3}|[ ]?[^\\t\\n\\v\\f\\r A-Za-z0-9]{1,8}"
    "|[\\t\\n\\v\\f\\r ]{1,16}"
)


def chunks(text: str, pattern: str) -> list[str]:
    """Provided: split text into pre-tokenizer chunks."""
    return re.findall(pattern, text)


def utf8(text: str) -> list[int]:
    """Provided: a chunk's UTF-8 bytes; a lone surrogate becomes U+FFFD, as in a browser."""
    clean = "".join("\ufffd" if 0xD800 <= ord(c) <= 0xDFFF else c for c in text)
    return list(clean.encode("utf-8"))


def _shape(m: Matrix, name: str) -> tuple[int, int]:
    columns = len(m[0]) if m else 0
    if (
        not m
        or columns == 0
        or any(len(row) != columns or not all(math.isfinite(v) for v in row) for row in m)
    ):
        raise ValueError(f"{name} must be a nonempty matrix of finite numbers")
    return len(m), columns


def _matmul(a: Matrix, b: Matrix) -> Matrix:
    return [
        [sum(v * b[k][j] for k, v in enumerate(row)) for j in range(len(b[0]))]
        for row in a
    ]


def causal_self_attention(x: Matrix, wq: Matrix, wk: Matrix, wv: Matrix) -> Attention:
    """Causal self-attention for one head.

    x is [sequence][model]; wq and wk are [model][head]; wv is [model][value]. Scores are
    q·k / sqrt(head). Position i may only attend to positions j <= i: the weight of every
    later position is exactly 0, and each row of weights sums to 1. The output row i is the
    weighted sum of the value rows. Raises ValueError for empty, ragged, non-finite or
    mismatched matrices.
    """
    _, model = _shape(x, "x")
    q_rows, head = _shape(wq, "wq")
    k_rows, k_head = _shape(wk, "wk")
    v_rows, _ = _shape(wv, "wv")
    if q_rows != model or k_rows != model or v_rows != model or k_head != head:
        raise ValueError("weight shapes do not match x")
    q, k, v = _matmul(x, wq), _matmul(x, wk), _matmul(x, wv)
    scale = math.sqrt(head)
    weights: Matrix = []
    for i, qi in enumerate(q):
        scores = [sum(a * b for a, b in zip(kj, qi, strict=True)) / scale for kj in k[: i + 1]]
        top = max(scores)
        exps = [math.exp(s - top) for s in scores]
        total = sum(exps)
        # The mask: positions after i get exactly zero weight.
        weights.append([exps[j] / total if j <= i else 0.0 for j in range(len(q))])
    return {"weights": weights, "output": _matmul(weights, v)}


def train_bpe(corpus: str, pattern: str, merges: int) -> list[list[int]]:
    """Trains byte-level BPE merges on a corpus.

    Split the corpus into chunks with the pattern, and each chunk into its UTF-8 bytes
    (token ids 0-255). Repeat up to `merges` times: count every adjacent pair inside each
    chunk (a pair never spans two chunks), take the most frequent pair (ties: the smallest
    left id, then the smallest right id), stop if it occurs fewer than 2 times, and otherwise
    replace it, left to right and without overlaps, by the new id 256 + its index. Returns the merges as [left, right]
    pairs. Raises ValueError if merges is not a nonnegative int (a bool is not).
    """
    if type(merges) is not int or merges < 0:
        raise ValueError("merges must be a nonnegative integer")
    words = [utf8(chunk) for chunk in chunks(corpus, pattern)]
    learned: list[list[int]] = []
    while len(learned) < merges:
        pairs: dict[tuple[int, int], int] = {}
        for ids in words:
            for pair in itertools.pairwise(ids):
                pairs[pair] = pairs.get(pair, 0) + 1
        if not pairs:
            break
        best = min(pairs, key=lambda p: (-pairs[p], p))
        if pairs[best] < 2:
            break
        new_id = 256 + len(learned)
        learned.append(list(best))
        for index, ids in enumerate(words):
            merged: list[int] = []
            i = 0
            while i < len(ids):
                if i + 1 < len(ids) and (ids[i], ids[i + 1]) == best:
                    merged.append(new_id)
                    i += 2
                else:
                    merged.append(ids[i])
                    i += 1
            words[index] = merged
    return learned
