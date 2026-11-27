"""Chapter 9, section 9.7: the LangChain ChatOllama shape from the page, made
runnable offline. With LIVE unset, ChatOllama is a stand-in that returns the
chapter's recorded reply; with LIVE=1 and langchain-ollama installed it is the
real class and talks to a local Ollama server.
"""

import importlib
import json
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Any

DATA = (
    Path(__file__).resolve().parents[4]
    / "assets"
    / "data"
    / "chapter09-recording.json"
)
recording = json.loads(DATA.read_text(encoding="utf-8"))
recorded_text = "".join(
    json.loads(line)["message"]["content"]
    for line in recording["ollama_lines"]
    if not json.loads(line).get("done")
)


class RecordedChatOllama:
    def __init__(self, **_options: Any) -> None:
        pass

    def invoke(self, _prompt: str) -> Any:
        return SimpleNamespace(content=recorded_text)


if os.environ.get("LIVE") == "1":
    module = importlib.import_module("langchain_ollama")
    ChatOllama = module.ChatOllama
else:
    ChatOllama = RecordedChatOllama

# region snippet
# from langchain_ollama import ChatOllama   # install separately for a live run
llm = ChatOllama(model="llama3.2:1b", temperature=0)
reply = llm.invoke("In one sentence, what does quantisation do to a model?")
print(reply.content)
# endregion snippet

if os.environ.get("LIVE") != "1":
    print("EXAMPLE: recorded reply; no Ollama server was contacted")
