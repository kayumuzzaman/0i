"""The chapter's teaching tokenizer: byte-level BPE over the shipped vocabulary.

It is not any provider's tokenizer. Run from code/py: uv run python examples/04/tokenizer.py
"""

import itertools
import json
import re
from pathlib import Path
from typing import TypedDict

VOCAB_FILE = Path(__file__).resolve().parents[4] / "assets" / "data" / "chapter04-vocab.js"
PREFIX = "window.CHAPTER04_VOCAB = "


class Vocab(TypedDict):
    name: str
    provenance: str
    pattern: str
    merges: list[list[int]]
    corpus: str


def load_vocab() -> Vocab:
    for line in VOCAB_FILE.read_text(encoding="utf-8").splitlines():
        if line.startswith(PREFIX):
            vocab: Vocab = json.loads(line.removeprefix(PREFIX).removesuffix(";"))
            return vocab
    raise ValueError(f"no vocabulary in {VOCAB_FILE}")


def utf8(text: str) -> bytes:
    try:
        return text.encode("utf-8")
    except UnicodeEncodeError:
        # Match the browser's TextEncoder: a lone surrogate becomes U+FFFD.
        return "".join(
            "\ufffd" if 0xD800 <= ord(c) <= 0xDFFF else c for c in text
        ).encode("utf-8")


# region merge
Ranks = dict[tuple[int, int], int]  # pair -> the order it was learned in


def encode_chunk(ids: list[int], ranks: Ranks) -> list[int]:
    ids = list(ids)
    while len(ids) > 1:
        # Find the adjacent pair that was learned earliest (the lowest rank).
        never = len(ranks)  # a rank no learned pair has
        pairs = [(ranks.get(p, never), p) for p in itertools.pairwise(ids)]
        rank, best = min(pairs)
        if rank == never:
            break  # no learned pair is left in this chunk
        merged: list[int] = []
        i = 0
        while i < len(ids):
            if i + 1 < len(ids) and (ids[i], ids[i + 1]) == best:
                merged.append(256 + rank)  # merge r is token 256 + r
                i += 2
            else:
                merged.append(ids[i])
                i += 1
        ids = merged
    return ids
# endregion merge


_cache: dict[int, tuple[dict[tuple[int, int], int], dict[str, list[int]]]] = {}


def _state(vocab: Vocab) -> tuple[dict[tuple[int, int], int], dict[str, list[int]]]:
    state = _cache.get(id(vocab))
    if state is None:
        ranks = {(a, b): r for r, (a, b) in enumerate(vocab["merges"])}
        state = _cache[id(vocab)] = (ranks, {})
    return state


def encode(text: str, vocab: Vocab) -> list[int]:
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("text must be a string")
    ranks, chunks = _state(vocab)
    ids: list[int] = []
    for chunk in re.findall(vocab["pattern"], text):
        cached = chunks.get(chunk)
        if cached is None:
            cached = chunks[chunk] = encode_chunk(list(utf8(chunk)), ranks)
        ids.extend(cached)
    return ids


def count_tokens(text: str, vocab: Vocab) -> int:
    return len(encode(text, vocab))


def token_bytes(token: int, vocab: Vocab) -> bytes:
    if token < 256:
        return bytes([token])
    left, right = vocab["merges"][token - 256]
    return token_bytes(left, vocab) + token_bytes(right, vocab)


def decode(ids: list[int], vocab: Vocab) -> str:
    return b"".join(token_bytes(i, vocab) for i in ids).decode("utf-8")


def piece(token: int, vocab: Vocab) -> str:
    """A token's text, or its bytes in hex when it is only part of a character."""
    raw = token_bytes(token, vocab)
    try:
        return json.dumps(raw.decode("utf-8"), ensure_ascii=False)
    except UnicodeDecodeError:
        return "<" + " ".join(f"{b:02x}" for b in raw) + ">"


if __name__ == "__main__":
    vocab = load_vocab()
    print(f"{vocab['name']}: {256 + len(vocab['merges'])} tokens")
    # region demo
    for text in ["The model reads tokens.", "Tokenization", "日本語", "🦊", "x = 4096"]:
        ids = encode(text, vocab)
        pieces = " ".join(piece(i, vocab) for i in ids)
        print(f"{len(text):>2} chars {len(utf8(text)):>2} bytes {len(ids):>2} tokens  {pieces}")
    # endregion demo
