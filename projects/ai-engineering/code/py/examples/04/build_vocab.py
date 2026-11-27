"""Train the chapter's teaching BPE vocabulary and write assets/data/chapter04-vocab.js.

Run from code/py:  uv run python examples/04/build_vocab.py --write
Without --write it only prints a summary. The output is deterministic: the same corpus,
pattern and merge count always give the same merges, and a test checks the shipped file.
"""

import itertools
import json
import re
import sys
from pathlib import Path

VOCAB_FILE = Path(__file__).resolve().parents[4] / "assets" / "data" / "chapter04-vocab.js"
MERGES = 320
# Pre-tokenizer: words with an optional leading space, up to three digits, other symbols
# (including CJK and emoji), and whitespace runs. Chunks are capped so long runs stay fast.
PATTERN = (
    "[ ]?[A-Za-z]{1,16}|[ ]?[0-9]{1,3}|[ ]?[^\\t\\n\\v\\f\\r A-Za-z0-9]{1,8}"
    "|[\\t\\n\\v\\f\\r ]{1,16}"
)
PROVENANCE = (
    "Teaching tokenizer for Chapter 4, trained on the author-written corpus below: "
    "a byte-level BPE with 256 byte tokens plus learned merges. It is not any provider's "
    "tokenizer, and its counts are not a provider's billed counts."
)
# Author-written training text (2026-11-18). Small on purpose: you can read all of it.
CORPUS = """\
A language model reads tokens, not letters or words. A tokenizer splits the text into \
pieces and gives each piece a number. The model never sees the text itself; it sees the \
numbers. Common words become one token. Rare words, names and numbers are split into \
several tokens. Text in other scripts, like Japanese or Chinese, and emoji often need \
more tokens, because the training text had fewer of them.

The model turns each token into a vector, an embedding. The transformer then mixes \
information between the positions with attention. Each position asks a question, the \
query, and compares it with the keys of the earlier positions. The answers, the values, \
are added together with those weights. A causal model can only look back: the future is \
masked. After many layers, the model gives a score to every token in the vocabulary, and \
the next token is chosen from those scores. The new token is added to the text, and the \
loop runs again until the model writes an end token or reaches the limit.

Training changes the weights so the next token gets a higher probability. The loss \
measures how surprised the model was. The learning rate sets the size of each step. \
If the model learns the training text but fails on new text, it is overfitting. \
Pre-training reads a huge amount of text. Post-training then teaches the model to follow \
instructions, to prefer the answers people rate higher, and, with reinforcement \
learning, to reason step by step when the answer can be checked.

You pay for tokens: the tokens you send in, and the tokens the model writes out. \
Count them before you send a request, and the cost is easy to estimate. The same text \
can be a different number of tokens for a different tokenizer, so count with the \
tokenizer of the model you will use. The the the: repeated text is cheap to learn.
"""


def _to_bytes(text: str) -> bytes:
    try:
        return text.encode("utf-8")
    except UnicodeEncodeError:
        # Match the browser's TextEncoder: a lone surrogate becomes U+FFFD.
        return "".join(
            "\ufffd" if 0xD800 <= ord(c) <= 0xDFFF else c for c in text
        ).encode("utf-8")


def train(corpus: str, pattern: str, merges: int) -> list[list[int]]:
    """Most frequent adjacent pair first; ties go to the smallest (left, right) ids.
    Stops early when no pair occurs at least twice."""
    counts: dict[tuple[int, ...], int] = {}
    for chunk in re.findall(pattern, corpus):
        key = tuple(_to_bytes(chunk))
        counts[key] = counts.get(key, 0) + 1
    words = [(list(k), n) for k, n in counts.items()]
    learned: list[list[int]] = []
    for step in range(merges):
        pairs: dict[tuple[int, int], int] = {}
        for ids, n in words:
            for pair in itertools.pairwise(ids):
                pairs[pair] = pairs.get(pair, 0) + n
        if not pairs:
            break
        best = min(pairs, key=lambda p: (-pairs[p], p))
        if pairs[best] < 2:
            break
        new_id = 256 + step
        learned.append([best[0], best[1]])
        for index, (ids, n) in enumerate(words):
            merged: list[int] = []
            i = 0
            while i < len(ids):
                if i + 1 < len(ids) and (ids[i], ids[i + 1]) == best:
                    merged.append(new_id)
                    i += 2
                else:
                    merged.append(ids[i])
                    i += 1
            words[index] = (merged, n)
    return learned


def render() -> str:
    vocab = {
        "name": "chapter04-teaching-bpe",
        "provenance": PROVENANCE,
        "pattern": PATTERN,
        "merges": train(CORPUS, PATTERN, MERGES),
        "corpus": CORPUS,
    }
    return (
        "// From Zero to AI Engineer, Chapter 4: the TEACHING tokenizer's vocabulary.\n"
        "// Not any provider's tokenizer. Generated by code/py/examples/04/build_vocab.py;\n"
        "// do not edit by hand. Both code tracks read the JSON on the next line.\n"
        f"window.CHAPTER04_VOCAB = {json.dumps(vocab, ensure_ascii=False)};\n"
    )


if __name__ == "__main__":
    text = render()
    if sys.argv[1:] == ["--write"]:
        VOCAB_FILE.write_text(text, encoding="utf-8")
    elif sys.argv[1:]:
        raise SystemExit("usage: build_vocab.py [--write]")
    merges = json.loads(text.splitlines()[3].split(" = ", 1)[1].rstrip(";"))["merges"]
    print(f"{len(merges)} merges, vocabulary of {256 + len(merges)} tokens")
