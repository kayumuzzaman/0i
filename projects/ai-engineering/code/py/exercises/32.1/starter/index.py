"""Exercise 32.1 Starter: Spotlighting Context Sanitizer."""

from __future__ import annotations


def spotlight_context(raw_input: str) -> str:
    # TODO: Wrap in <untrusted_content> and escape every < and > in the input
    return raw_input


def validate_context_fence(fenced: str) -> bool:
    # TODO: Validate strict outer boundaries and that no < or > is left inside
    return False
