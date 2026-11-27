"""Exercise 27.1: ChatML Formatter.

Starter template.
"""

from __future__ import annotations

from typing import TypedDict


class ChatMessage(TypedDict):
    role: str
    content: str


def format_chat_message(_message: dict[str, str]) -> str:
    """Formats a single message into <|im_start|>role\\ncontent<|im_end|>."""
    # TODO: Validate role and content, format into ChatML token
    return ""


def format_chatml(_messages: list[dict[str, str]]) -> str:
    """Formats a list of messages into ChatML tokens joined by newlines."""
    # TODO: Format all turns and join with newline
    return ""


formatChatMessage = format_chat_message
formatChatML = format_chatml
