"""Chapter 7, "The LangChain way": the page's chat-model call, made runnable
offline. With LIVE unset, init_chat_model resolves to the book's fake chat model
replaying the EXAMPLE recording; with LIVE=1 and the packages installed, it
resolves to LangChain's real init_chat_model.
"""

import importlib
import json
import os
from pathlib import Path
from typing import Any, cast

from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

STREAM_FILE = (
    Path(__file__).resolve().parents[4]
    / "assets"
    / "data"
    / "chapter07-stream-formats.js"
)
PREFIX = "window.CH7_STREAMS = "
source = STREAM_FILE.read_text(encoding="utf-8").strip()
if not source.startswith(PREFIX) or not source.endswith(";"):
    raise ValueError("chapter07-stream-formats.js has an unexpected shape")
streams = cast(dict[str, Any], json.loads(source[len(PREFIX) : -1]))
events = cast(list[dict[str, Any]], streams["streams"]["anthropic"]["events"])


def _delta_text(event: dict[str, Any]) -> str:
    data = cast(dict[str, Any], event["data"])
    delta = cast(dict[str, Any], data.get("delta") or {})
    text = delta.get("text", "")
    return text if isinstance(text, str) else ""


recorded: str = "".join(_delta_text(event) for event in events)


def init_chat_model(_model: str) -> Any:
    if os.environ.get("LIVE") == "1":
        chat_models = importlib.import_module("langchain.chat_models")
        return chat_models.init_chat_model(_model)
    return GenericFakeChatModel(messages=iter([AIMessage(content=recorded)] * 1000))


# region snippet
# uv add langchain langchain-anthropic   (pin the versions you install)
# from langchain.chat_models import init_chat_model   # the live import (LIVE=1)
model = init_chat_model("anthropic:claude-opus-5-5")
for chunk in model.stream("Why pin a model version?"):
    print(chunk.text, end="", flush=True)
# endregion snippet
