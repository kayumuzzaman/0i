"""Shared pieces for lab 09: types, recordings, a fake browser model and the live Ollama transport.

The TypeScript track runs a model in the browser with Transformers.js. Python has no browser, so the
`BrowserModel` protocol is the same idea with `transformers` running locally (see TransformersModel).
Offline, everything here replays a recording.
"""

from __future__ import annotations

import importlib
import json
import threading
import urllib.request
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any, Protocol, TypedDict

DATA = Path(__file__).resolve().parents[4] / "assets" / "data"


class Message(TypedDict):
    role: str
    content: str


class ChatTemplate(TypedDict):
    name: str
    bos: str
    roles: dict[str, str]
    generation: str
    special_tokens: list[str]


class ChatResult(TypedDict):
    text: str
    chunks: list[str]
    tokens: int | None
    done_reason: str | None
    tokens_per_second: float | None


class ChatBackend(Protocol):
    name: str

    def chat(self, messages: list[Message]) -> ChatResult: ...


class BrowserModel(Protocol):
    def load(self, model_id: str, dtype: str | None = None, device: str | None = None) -> None: ...

    def generate(self, prompt: str) -> Iterable[str]: ...

    def unload(self) -> None: ...


# Sends the request and returns the response body as NDJSON lines.
OllamaTransport = Callable[[dict[str, Any]], list[str]]


def _window_object(name: str) -> dict[str, Any]:
    text = (DATA / name).read_text(encoding="utf-8")
    start = text.index("{", text.index("window."))
    return json.loads(text[start : text.rindex("}") + 1])


def load_templates() -> dict[str, ChatTemplate]:
    return _window_object("chapter09-chat-templates.js")["templates"]


def quantisation_data() -> dict[str, Any]:
    return _window_object("chapter09-quantisation.js")


_recording = json.loads((DATA / "chapter09-recording.json").read_text(encoding="utf-8"))
PROVENANCE: str = _recording["provenance"]
RECORDED_MESSAGES: list[Message] = _recording["messages"]
# The local model for the live Ollama run: the same pin as Chapter 5 (fact ollama-lab-model).
PINNED_OLLAMA_MODEL = "llama3.2:1b"


def recorded_ollama_transport(request: dict[str, Any]) -> list[str]:
    """Replays the recorded Ollama stream, and only for the recorded conversation. No network."""
    if json.dumps(request["messages"]) != json.dumps(_recording["messages"]):
        raise ValueError("no recording for these messages; start Ollama and run with LIVE=1 BACKEND=ollama")
    return list(_recording["ollama_lines"])


class RecordedBrowserModel:
    """A stand-in for a real model that replays recorded chunks and logs what it was asked."""

    def __init__(self) -> None:
        self.loads: list[tuple[str, str | None, str | None]] = []
        self.prompts: list[str] = []
        self.unloads = 0
        self._ready = False

    def load(self, model_id: str, dtype: str | None = None, device: str | None = None) -> None:
        self.loads.append((model_id, dtype, device))
        self._ready = True

    def generate(self, prompt: str) -> Iterator[str]:
        if not self._ready:
            raise RuntimeError("model is not loaded")
        self.prompts.append(prompt)
        yield from _recording["browser_chunks"]

    def unload(self) -> None:
        self._ready = False
        self.unloads += 1


def live_ollama_transport(base_url: str = "http://127.0.0.1:11434") -> OllamaTransport:
    """Live path: needs a running Ollama (`ollama serve`) and the model pulled. Only used with LIVE=1."""

    def send(request: dict[str, Any]) -> list[str]:
        http_request = urllib.request.Request(
            f"{base_url}/api/chat",
            data=json.dumps(request).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(http_request, timeout=120) as response:
                return response.read().decode().split("\n")
        except OSError as error:
            raise RuntimeError(
                f"cannot reach Ollama at {base_url}; start it (ollama serve) and pull {request['model']}"
            ) from error

    return send


class TransformersModel:
    """Live path: the `transformers` library running a model on this machine (never used offline).

    A sketch of the Python counterpart to Transformers.js: it needs `pip install transformers torch`
    and downloads the model. The chat template already contains the special tokens, so the prompt is
    tokenised with add_special_tokens=False (the Transformers docs warn about doubling them).
    """

    def __init__(self) -> None:
        self._tokenizer: Any = None
        self._model: Any = None

    def load(self, model_id: str, dtype: str | None = None, device: str | None = None) -> None:
        transformers = importlib.import_module("transformers")
        self._tokenizer = transformers.AutoTokenizer.from_pretrained(model_id)
        self._model = transformers.AutoModelForCausalLM.from_pretrained(model_id)

    def generate(self, prompt: str) -> Iterator[str]:
        transformers = importlib.import_module("transformers")
        streamer = transformers.TextIteratorStreamer(self._tokenizer, skip_prompt=True)
        inputs = self._tokenizer(prompt, return_tensors="pt", add_special_tokens=False)
        worker = threading.Thread(
            target=self._model.generate,
            kwargs={**inputs, "streamer": streamer, "max_new_tokens": 128},
        )
        worker.start()
        yield from streamer
        worker.join()

    def unload(self) -> None:
        self._model = None
        self._tokenizer = None
