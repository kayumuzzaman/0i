"""Tests for Exercise 27.1: ChatML Formatter."""

from __future__ import annotations

import pytest

from bookrun.target import load

ex = load("index")


def test_formats_single_turn_into_valid_chatml_token() -> None:
    formatted = ex.format_chat_message({"role": "user", "content": "Hello world"})
    assert formatted == "<|im_start|>user\nHello world<|im_end|>"


def test_formats_multi_turn_conversation_joined_by_newlines() -> None:
    conversation = [
        {"role": "system", "content": "You are a concise assistant."},
        {"role": "user", "content": "What is distillation?"},
        {"role": "assistant", "content": "Transferring dark knowledge to a smaller model."},
    ]
    expected = (
        "<|im_start|>system\nYou are a concise assistant.<|im_end|>\n"
        "<|im_start|>user\nWhat is distillation?<|im_end|>\n"
        "<|im_start|>assistant\nTransferring dark knowledge to a smaller model.<|im_end|>"
    )
    assert ex.format_chatml(conversation) == expected


def test_rejects_invalid_role_with_descriptive_error() -> None:
    with pytest.raises(ValueError, match="Invalid role"):
        ex.format_chat_message({"role": "operator", "content": "Test"})


def test_rejects_empty_or_whitespace_only_content() -> None:
    with pytest.raises(ValueError, match="cannot be empty"):
        ex.format_chat_message({"role": "user", "content": "   "})


def test_keeps_the_content_exactly_as_written() -> None:
    # Whitespace in a training sample is part of what the model learns.
    code = "def f():\n    return 1\n"
    formatted = ex.format_chat_message({"role": "assistant", "content": code})
    assert formatted == f"<|im_start|>assistant\n{code}<|im_end|>"
