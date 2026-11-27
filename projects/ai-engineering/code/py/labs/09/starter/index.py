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
    """Checkpoint 1. Render messages with a template.

    Output: `template["bos"]`, then each message through `template["roles"][message["role"]]`
    (replace `{content}` with the content, character for character: a content such as "{x}" or
    "{content}" must come out unchanged, so do not use str.format), then `template["generation"]`
    only when `add_generation_prompt` is true.
    Contract: an empty `messages` list, or a role the template has no format for, raises ValueError.
    """
    raise NotImplementedError("Implement lab 09 render_chat_template")


def read_ollama_stream(lines: list[str]) -> ChatResult:
    """Checkpoint 2. Read an Ollama /api/chat stream: one JSON object per line, blank lines ignored.

    Every non-final line carries `message.content`; collect the nonempty ones as `chunks`.
    The final line has `done: true`, `done_reason`, `eval_count` (tokens) and `eval_duration` (nanoseconds).
    Return text = chunks joined, tokens = eval_count, done_reason = done_reason, and
    tokens_per_second = eval_count / (eval_duration / 1e9). Use None for any value the final line lacks;
    a zero or missing eval_duration gives None, never a division error.
    Contract: raise ValueError for a line that is not JSON, for a stream that ends without a `done: true`
    line (the message must contain the word "done"), and for any line after the done line.
    """
    _ = json
    raise NotImplementedError("Implement lab 09 read_ollama_stream")


class OllamaChat:
    """Checkpoint 3a. Ollama behind the common interface. `name` is `ollama:{model}`.

    `chat` calls the transport once with exactly {"model": model, "messages": messages, "stream": True}
    and returns the parsed stream. A transport error propagates unchanged.
    """

    def __init__(self, transport: OllamaTransport, model: str) -> None:
        self._transport = transport
        self._model = model
        self.name = f"ollama:{model}"

    def chat(self, messages: list[Message]) -> ChatResult:
        raise NotImplementedError("Implement lab 09 OllamaChat.chat")


class BrowserChat:
    """Checkpoint 3b. A locally running model behind the same interface (the browser model in the TS track).

    `name` is `browser:{model_id}`. The first `chat` loads the model (`model.load(model_id, dtype, device)`);
    later calls reuse it. Each call renders the messages with `render_chat_template(template, messages, True)`,
    collects the chunks `model.generate(prompt)` yields, and returns text = chunks joined with tokens,
    done_reason and tokens_per_second all None. `close()` calls `model.unload()` and the next `chat`
    loads again. Errors (an empty message list, a failing generate) propagate unchanged.
    """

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
        self.name = f"browser:{model_id}"

    def chat(self, messages: list[Message]) -> ChatResult:
        raise NotImplementedError("Implement lab 09 BrowserChat.chat")

    def close(self) -> None:
        raise NotImplementedError("Implement lab 09 BrowserChat.close")


class Comparison(TypedDict):
    backend: str
    text: str
    chunk_count: int
    tokens: int | None
    done_reason: str | None


def compare_chats(backends: list[ChatBackend], messages: list[Message]) -> list[Comparison]:
    """Checkpoint 4. Send the same messages to each backend, one after the other and in the order given.

    Return one row per backend: backend = its name, text, chunk_count = len(chunks), tokens, done_reason.
    Contract: an empty backend list, or two backends with the same name, raises ValueError before any chat.
    """
    raise NotImplementedError("Implement lab 09 compare_chats")
