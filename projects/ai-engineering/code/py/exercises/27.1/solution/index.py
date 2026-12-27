"""Exercise 27.1: ChatML Formatter.

Validates and formats role/content objects into ChatML tokens with proper start and end markers.
"""

from __future__ import annotations

from typing import Any, TypedDict, cast


class ChatMessage(TypedDict):
    role: str
    content: str


ALLOWED_ROLES = {"system", "user", "assistant"}


def format_chat_message(message: Any) -> str:
    """Formats a single message into <|im_start|>role\\ncontent<|im_end|>."""
    if not isinstance(message, dict):
        raise TypeError("Message must be a dictionary")
    msg: dict[str, Any] = cast(dict[str, Any], message)

    raw_role = msg.get("role", "")
    role = str(raw_role).strip().lower() if raw_role is not None else ""
    if role not in ALLOWED_ROLES:
        raise ValueError(f"Invalid role '{msg.get('role')}'. Allowed roles: system, user, assistant")

    content = msg.get("content")
    if not isinstance(content, str) or not content.strip():
        raise ValueError("Message content cannot be empty")

    # The content is kept exactly as written: in training data the whitespace
    # is part of the target (indented code, a trailing newline).
    return f"<|im_start|>{role}\n{content}<|im_end|>"


def format_chatml(messages: Any) -> str:
    """Formats a list of messages into ChatML tokens joined by newlines."""
    if not isinstance(messages, list) or not messages:
        raise ValueError("Messages must be a non-empty list")
    msgs: list[Any] = cast(list[Any], messages)

    return "\n".join(format_chat_message(m) for m in msgs)


# CamelCase aliases for cross-language compatibility
formatChatMessage = format_chat_message
formatChatML = format_chatml
