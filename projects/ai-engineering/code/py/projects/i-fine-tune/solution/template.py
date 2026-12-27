"""Step 2: lay a record out with the model's own chat template, and find the trained part.

In the real run the template comes from the model's tokenizer::

    from transformers import AutoTokenizer
    tokenizer = AutoTokenizer.from_pretrained("Qwen/Qwen2.5-0.5B-Instruct")

and TRL's SFTTrainer applies it for you. This module does the same split by
hand, so that you can see it and test it without ``transformers``:

- the *prompt text* is the prompt rendered with ``add_generation_prompt=True``,
  which ends with the opening of the assistant's turn;
- the *completion text* is what the full conversation adds after that: the
  reply and the marker that ends it. The loss is computed on these tokens only.

The split is only right if the full render starts with the prompt render. Some
templates rewrite earlier turns once a later one exists, and then it does not,
so ``split_record`` refuses such a record instead of training on a wrong mask.

``StubQwenTokenizer`` has the same ``apply_chat_template`` signature as a
Hugging Face tokenizer for the arguments used here, and reproduces the
plain-message branch of the template in ``Qwen/Qwen2.5-0.5B-Instruct``'s
``tokenizer_config.json`` (checked 27 December 2026): ``<|im_start|>role``, a
newline, the content, ``<|im_end|>`` and a newline per turn, a default system
turn when there is none, and ``<|im_start|>assistant`` and a newline as the
generation prompt. The test marked ``local`` compares it with the real
tokenizer when ``transformers`` and the download are available.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any, Protocol, TypedDict

DEFAULT_SYSTEM = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant."


class ChatTokenizer(Protocol):
    def apply_chat_template(
        self, conversation: Any, tokenize: bool = ..., add_generation_prompt: bool = ...
    ) -> Any: ...


class StubQwenTokenizer:
    """A stand-in for the Qwen2.5 tokenizer's ``apply_chat_template``, text only."""

    def apply_chat_template(
        self,
        conversation: Sequence[Mapping[str, str]],
        tokenize: bool = True,
        add_generation_prompt: bool = False,
    ) -> str:
        if tokenize:
            raise NotImplementedError("the stub renders text only: pass tokenize=False")
        out = ""
        if not conversation or conversation[0]["role"] != "system":
            out += f"<|im_start|>system\n{DEFAULT_SYSTEM}<|im_end|>\n"
        for m in conversation:
            out += f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n"
        if add_generation_prompt:
            out += "<|im_start|>assistant\n"
        return out


class Split(TypedDict):
    prompt: str
    completion: str


def split_record(tokenizer: ChatTokenizer, record: Mapping[str, Sequence[Mapping[str, str]]]) -> Split:
    """The prompt text and the completion text of one prompt-completion record."""
    prompt = list(record["prompt"])
    full = tokenizer.apply_chat_template(
        prompt + list(record["completion"]), tokenize=False, add_generation_prompt=False
    )
    head = tokenizer.apply_chat_template(prompt, tokenize=False, add_generation_prompt=True)
    if not isinstance(full, str) or not isinstance(head, str):
        raise TypeError("apply_chat_template(tokenize=False) must return text")
    if not full.startswith(head):
        raise ValueError("the template renders the prompt differently once the reply is added")
    return {"prompt": head, "completion": full[len(head):]}
