"""Exercise 27.1's tests. The TypeScript twin is in ``code/ts/exercises/27.1/tests/``."""

from __future__ import annotations

from typing import Any

import pytest

from bookrun.target import load

ex = load("index")

PROMPT = [
    {"role": "system", "content": "Reply with JSON."},
    {"role": "user", "content": "Subject: Export is broken\n\nThe CSV export times out."},
]
REPLY = [{"role": "assistant", "content": '{"category":"bug"}'}]


def test_every_prompt_token_is_ignored_and_every_reply_token_is_trained() -> None:
    tok = ex.StubTokenizer()
    example = ex.build_example(tok, PROMPT, REPLY)
    assert len(example["labels"]) == len(example["inputIds"])
    trained = [i for i, label in zip(example["inputIds"], example["labels"], strict=True) if label != ex.IGNORE]
    assert tok.decode(trained) == '{"category":"bug"}<|im_end|>\n'


def test_the_labels_are_the_input_ids_where_they_are_not_ignored() -> None:
    example = ex.build_example(ex.StubTokenizer(), PROMPT, REPLY)
    for i, label in zip(example["inputIds"], example["labels"], strict=True):
        assert label in (ex.IGNORE, i)
    assert example["labels"][0] == ex.IGNORE, "the first token is the prompt's"


def test_a_missing_system_turn_still_gets_the_templates_default_and_it_is_not_trained() -> None:
    tok = ex.StubTokenizer()
    example = ex.build_example(tok, PROMPT[1:], REPLY)
    text = tok.decode(example["inputIds"])
    assert text.startswith("<|im_start|>system\nYou are Qwen")
    trained = [i for i, label in zip(example["inputIds"], example["labels"], strict=True) if label != ex.IGNORE]
    assert "You are Qwen" not in tok.decode(trained)


def test_a_template_that_rewrites_the_prompt_is_refused() -> None:
    class Rewriting:
        """A tokenizer whose template drops text once a reply follows."""

        def __init__(self) -> None:
            self.inner: Any = ex.StubTokenizer()

        def apply_chat_template(
            self, messages: list[dict[str, str]], tokenize: bool = False, add_generation_prompt: bool = False
        ) -> str:
            text = str(self.inner.apply_chat_template(messages, tokenize, add_generation_prompt))
            return text if add_generation_prompt else text.replace("CSV ", "")

        def encode(self, text: str) -> list[int]:
            return list(self.inner.encode(text))

    with pytest.raises(ValueError):
        ex.build_example(Rewriting(), PROMPT, REPLY)


def test_the_trained_fraction_counts_only_labelled_tokens() -> None:
    example = ex.build_example(ex.StubTokenizer(), PROMPT, REPLY)
    trained = sum(1 for label in example["labels"] if label != ex.IGNORE)
    assert ex.trained_fraction(example) == pytest.approx(trained / len(example["labels"]))
    assert 0 < ex.trained_fraction(example) < 0.5
