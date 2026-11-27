import json
from collections.abc import Callable, Iterable
from typing import Any, Protocol, TypedDict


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


OllamaTransport = Callable[[dict[str, Any]], list[str]]


def render_chat_template(
    template: ChatTemplate, messages: list[Message], add_generation_prompt: bool = True
) -> str:
    if not messages:
        raise ValueError("messages must not be empty")
    parts: list[str] = []
    for message in messages:
        fmt = template["roles"].get(message["role"])
        if fmt is None:
            raise ValueError(f"template {template['name']} has no format for role {message['role']}")
        # replace(), not format(): the content may contain braces.
        parts.append(fmt.replace("{content}", message["content"]))
    tail = template["generation"] if add_generation_prompt else ""
    return template["bos"] + "".join(parts) + tail


def read_ollama_stream(lines: list[str]) -> ChatResult:
    chunks: list[str] = []
    final: dict[str, Any] | None = None
    for index, line in enumerate(lines, start=1):
        if line.strip() == "":
            continue
        if final is not None:
            raise ValueError(f"line {index} comes after the done line")
        try:
            event = json.loads(line)
        except json.JSONDecodeError as error:
            raise ValueError(f"line {index} is not JSON") from error
        if not isinstance(event, dict):
            raise ValueError(f"line {index} is not a JSON object")  # noqa: TRY004 (the contract says ValueError)
        record: dict[str, Any] = event  # pyright: ignore[reportUnknownVariableType]
        if record.get("done") is True:
            final = record
            continue
        message = record.get("message")
        content: Any = message.get("content") if isinstance(message, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if isinstance(content, str) and content != "":
            chunks.append(content)
    if final is None:
        raise ValueError("stream ended before a done line")
    count = final.get("eval_count")
    tokens = count if isinstance(count, int) and not isinstance(count, bool) else None
    duration = final.get("eval_duration")
    nanoseconds = duration if isinstance(duration, (int, float)) and not isinstance(duration, bool) else 0
    reason = final.get("done_reason")
    return {
        "text": "".join(chunks),
        "chunks": chunks,
        "tokens": tokens,
        "done_reason": reason if isinstance(reason, str) else None,
        "tokens_per_second": tokens / (nanoseconds / 1e9) if tokens is not None and nanoseconds > 0 else None,
    }


class OllamaChat:
    def __init__(self, transport: OllamaTransport, model: str) -> None:
        self._transport = transport
        self._model = model
        self.name = f"ollama:{model}"

    def chat(self, messages: list[Message]) -> ChatResult:
        lines = self._transport({"model": self._model, "messages": messages, "stream": True})
        return read_ollama_stream(lines)


class BrowserChat:
    def __init__(
        self,
        model: BrowserModel,
        template: ChatTemplate,
        model_id: str,
        dtype: str | None = None,
        device: str | None = None,
    ) -> None:
        self._model = model
        self._template = template
        self._model_id = model_id
        self._dtype = dtype
        self._device = device
        self._loaded = False
        self.name = f"browser:{model_id}"

    def chat(self, messages: list[Message]) -> ChatResult:
        prompt = render_chat_template(self._template, messages, True)
        if not self._loaded:
            self._model.load(self._model_id, self._dtype, self._device)
            self._loaded = True
        chunks = list(self._model.generate(prompt))
        return {
            "text": "".join(chunks),
            "chunks": chunks,
            "tokens": None,
            "done_reason": None,
            "tokens_per_second": None,
        }

    def close(self) -> None:
        self._model.unload()
        self._loaded = False


class Comparison(TypedDict):
    backend: str
    text: str
    chunk_count: int
    tokens: int | None
    done_reason: str | None


def compare_chats(backends: list[ChatBackend], messages: list[Message]) -> list[Comparison]:
    if not backends:
        raise ValueError("need at least one backend")
    names = [b.name for b in backends]
    if len(set(names)) != len(names):
        raise ValueError("backend names must be unique")
    rows: list[Comparison] = []
    for backend in backends:
        result = backend.chat(messages)
        rows.append(
            {
                "backend": backend.name,
                "text": result["text"],
                "chunk_count": len(result["chunks"]),
                "tokens": result["tokens"],
                "done_reason": result["done_reason"],
            }
        )
    return rows
