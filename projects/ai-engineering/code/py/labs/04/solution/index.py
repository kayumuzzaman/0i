"""Lab 04: count tokens with the chapter's teaching tokenizer, then estimate cost."""

import itertools
import math
import re
from typing import TypedDict


class Vocab(TypedDict):
    pattern: str
    merges: list[list[int]]


class Price(TypedDict):
    input_per_mtok: float
    output_per_mtok: float


def chunks(text: str, pattern: str) -> list[str]:
    """Provided: split text into pre-tokenizer chunks."""
    return re.findall(pattern, text)


def utf8(text: str) -> list[int]:
    """Provided: a chunk's UTF-8 bytes; a lone surrogate becomes U+FFFD, as in a browser."""
    clean = "".join("\ufffd" if 0xD800 <= ord(c) <= 0xDFFF else c for c in text)
    return list(clean.encode("utf-8"))


def encode_chunk(ids: list[int], merges: list[list[int]]) -> list[int]:
    """Checkpoint 1. Applies BPE merges to one chunk's ids.

    Merge number r turns the pair merges[r] into the token id 256 + r. Repeatedly find the
    adjacent pair with the lowest rank r, replace every occurrence of it, left to right
    without overlaps, and stop when no adjacent pair is in the merge list. Do not change
    the input list.
    """
    ranks = {(a, b): r for r, (a, b) in enumerate(merges)}
    current = list(ids)
    while len(current) > 1:
        found = [ranks[p] for p in itertools.pairwise(current) if p in ranks]
        if not found:
            break
        rank = min(found)
        pair = (merges[rank][0], merges[rank][1])
        merged: list[int] = []
        i = 0
        while i < len(current):
            if i + 1 < len(current) and (current[i], current[i + 1]) == pair:
                merged.append(256 + rank)
                i += 2
            else:
                merged.append(current[i])
                i += 1
        current = merged
    return current


def count_tokens(text: str, vocab: Vocab) -> int:
    """Checkpoint 2. The number of tokens in text.

    Split it into chunks with vocab["pattern"], encode each chunk's UTF-8 bytes with
    encode_chunk, and add up the lengths. Empty text has 0 tokens. Raise TypeError when
    text is not a str.
    """
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("text must be a string")
    cache: dict[str, int] = {}
    total = 0
    for chunk in chunks(text, vocab["pattern"]):
        if chunk not in cache:
            cache[chunk] = len(encode_chunk(utf8(chunk), vocab["merges"]))
        total += cache[chunk]
    return total


def estimate_cost(tokens_in: int, tokens_out: int, price: Price) -> float:
    """Checkpoint 3. The cost in US dollars of one request, with prices per million tokens.

    Raise ValueError when a token count is not a nonnegative int (a bool is not a count),
    or a price is negative or not finite.
    """
    for n in (tokens_in, tokens_out):
        if type(n) is not int or n < 0:
            raise ValueError("token counts must be nonnegative integers")
    for p in (price["input_per_mtok"], price["output_per_mtok"]):
        if not math.isfinite(p) or p < 0:
            raise ValueError("prices must be finite and nonnegative")
    return (tokens_in * price["input_per_mtok"] + tokens_out * price["output_per_mtok"]) / 1_000_000
