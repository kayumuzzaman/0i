"""Lab 04: count tokens with the chapter's teaching tokenizer, then estimate cost."""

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
    # TODO: build a rank lookup, then merge the lowest-ranked pair until none is left.
    raise NotImplementedError("Implement encode_chunk")


def count_tokens(text: str, vocab: Vocab) -> int:
    """Checkpoint 2. The number of tokens in text.

    Split it into chunks with vocab["pattern"], encode each chunk's UTF-8 bytes with
    encode_chunk, and add up the lengths. Empty text has 0 tokens. Raise TypeError when
    text is not a str.
    """
    # TODO: chunks -> utf8 -> encode_chunk -> sum of lengths. Cache repeated chunks.
    raise NotImplementedError("Implement count_tokens")


def estimate_cost(tokens_in: int, tokens_out: int, price: Price) -> float:
    """Checkpoint 3. The cost in US dollars of one request, with prices per million tokens.

    Raise ValueError when a token count is not a nonnegative int (a bool is not a count),
    or a price is negative or not finite.
    """
    # TODO: validate, then price input and output tokens separately.
    raise NotImplementedError("Implement estimate_cost")
