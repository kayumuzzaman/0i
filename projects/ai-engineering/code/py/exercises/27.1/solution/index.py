"""Exercise 27.1: mask the prompt out of the loss.

A supervised fine-tuning example is the whole conversation, rendered by the
model's own chat template, plus one label per token. A label is the token
itself where the model should learn to write it (the assistant's reply), and
``IGNORE`` (-100, the value PyTorch's cross-entropy skips) everywhere else.

``StubTokenizer`` stands in for a Hugging Face tokenizer: it has the same two
methods this exercise needs, ``apply_chat_template(messages, tokenize=False,
add_generation_prompt=...)`` and ``encode(text)``, and its template is the
plain-message branch of Qwen2.5's. Its ids are not Qwen's ids.
"""

from __future__ import annotations

import re
from typing import TypedDict

IGNORE = -100

DEFAULT_SYSTEM = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant."
_TOKEN = re.compile(r"<\|im_start\|>|<\|im_end\|>|\w+|\s|[^\w\s]")


class Message(TypedDict):
    role: str
    content: str


class Example(TypedDict):
    inputIds: list[int]
    labels: list[int]


class StubTokenizer:
    """The two methods of a Hugging Face tokenizer that the exercise uses."""

    def __init__(self) -> None:
        self.vocab: dict[str, int] = {"<|im_start|>": 1, "<|im_end|>": 2}

    def apply_chat_template(
        self, messages: list[Message], tokenize: bool = False, add_generation_prompt: bool = False
    ) -> str:
        if tokenize:
            raise NotImplementedError("the stub only renders text")
        out = ""
        if messages[0]["role"] != "system":
            out += f"<|im_start|>system\n{DEFAULT_SYSTEM}<|im_end|>\n"
        for m in messages:
            out += f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n"
        if add_generation_prompt:
            out += "<|im_start|>assistant\n"
        return out

    def encode(self, text: str) -> list[int]:
        ids: list[int] = []
        for piece in _TOKEN.findall(text):
            if piece not in self.vocab:
                self.vocab[piece] = len(self.vocab) + 1
            ids.append(self.vocab[piece])
        return ids

    def decode(self, ids: list[int]) -> str:
        names = {i: t for t, i in self.vocab.items()}
        return "".join(names[i] for i in ids)


def build_example(tokenizer: StubTokenizer, prompt: list[Message], completion: list[Message]) -> Example:
    """Render prompt + completion and label only the completion's tokens."""
    prompt_text = tokenizer.apply_chat_template(prompt, add_generation_prompt=True)
    full_text = tokenizer.apply_chat_template(prompt + completion, add_generation_prompt=False)
    if not full_text.startswith(prompt_text):
        raise ValueError("the template renders the prompt differently once the reply is added")
    prompt_ids = tokenizer.encode(prompt_text)
    ids = tokenizer.encode(full_text)
    if ids[: len(prompt_ids)] != prompt_ids:
        raise ValueError("the prompt's tokens are not a prefix of the full example's tokens")
    labels = [IGNORE] * len(prompt_ids) + ids[len(prompt_ids):]
    return {"inputIds": ids, "labels": labels}


def trained_fraction(example: Example) -> float:
    """The share of the example's tokens that the loss is computed on."""
    if not example["labels"]:
        return 0.0
    return sum(1 for label in example["labels"] if label != IGNORE) / len(example["labels"])
