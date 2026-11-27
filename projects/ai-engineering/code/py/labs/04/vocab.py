"""Loads the chapter's TEACHING tokenizer vocabulary (not any provider's) from the site's data file."""

import json
from pathlib import Path
from typing import TypedDict

PREFIX = "window.CHAPTER04_VOCAB = "


class Vocab(TypedDict):
    name: str
    provenance: str
    pattern: str
    merges: list[list[int]]
    corpus: str


def load_vocab() -> Vocab:
    file = Path(__file__).resolve().parents[4] / "assets" / "data" / "chapter04-vocab.js"
    for line in file.read_text(encoding="utf-8").splitlines():
        if line.startswith(PREFIX):
            vocab: Vocab = json.loads(line.removeprefix(PREFIX).removesuffix(";"))
            return vocab
    raise ValueError("no vocabulary in assets/data/chapter04-vocab.js")
