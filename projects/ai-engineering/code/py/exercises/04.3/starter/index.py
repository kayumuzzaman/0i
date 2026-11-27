"""Stretch exercise 04.3: causal self-attention and a tiny BPE trainer.

A matrix is a list of equal-length rows, shape [rows][columns], as in the Appendix D
tensor primer; PyTorch would hold the same numbers in a 2-D tensor.
"""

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


def causal_self_attention(x: Matrix, wq: Matrix, wk: Matrix, wv: Matrix) -> Attention:
    """Causal self-attention for one head.

    x is [sequence][model]; wq and wk are [model][head]; wv is [model][value]. Scores are
    q·k / sqrt(head). Position i may only attend to positions j <= i: the weight of every
    later position is exactly 0, and each row of weights sums to 1. The output row i is the
    weighted sum of the value rows. Raises ValueError for empty, ragged, non-finite or
    mismatched matrices.
    """
    # TODO: validate shapes, project Q, K and V, mask, softmax each row, mix the values.
    raise NotImplementedError("Implement causal_self_attention")


def train_bpe(corpus: str, pattern: str, merges: int) -> list[list[int]]:
    """Trains byte-level BPE merges on a corpus.

    Split the corpus into chunks with the pattern, and each chunk into its UTF-8 bytes
    (token ids 0-255). Repeat up to `merges` times: count every adjacent pair inside each
    chunk (a pair never spans two chunks), take the most frequent pair (ties: the smallest
    left id, then the smallest right id), stop if it occurs fewer than 2 times, and otherwise
    replace it, left to right and without overlaps, by the new id 256 + its index. Returns the merges as [left, right]
    pairs. Raises ValueError if merges is not a nonnegative int (a bool is not).
    """
    # TODO: count pairs, pick the best, merge it everywhere, repeat.
    raise NotImplementedError("Implement train_bpe")
