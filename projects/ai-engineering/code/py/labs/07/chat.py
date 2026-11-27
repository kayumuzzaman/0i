"""Lab 07: a streaming command-line chat over any provider.

    uv run python labs/07/chat.py openai                  # by hand, your starter, offline
    uv run python labs/07/chat.py openai-sdk --solution   # the official SDK, reference code
    uv run python labs/07/chat.py langchain               # a LangChain chat model
    LIVE=1 uv run python labs/07/chat.py anthropic        # a real call (needs a key)

Offline, every reply is an EXAMPLE recording (LangChain: its fake chat model replaying
the same text), whatever you type. Type /quit or press Ctrl-D to leave.
"""

import importlib
import os
import sys
from pathlib import Path
from typing import Any

import anthropic
import openai
from google import genai
from google.genai import types
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

NAMES = ["anthropic", "openai", "gemini", "compatible", "anthropic-sdk", "openai-sdk", "gemini-sdk", "langchain"]
args = sys.argv[1:]
use_solution = "--solution" in args
rest = [a for a in args if a != "--solution"]
name = rest[0] if rest else "anthropic"
if name not in NAMES or len(rest) > 1:
    raise SystemExit(f"usage: chat.py [{'|'.join(NAMES)}] [--solution]")
live = os.environ.get("LIVE") == "1"

# starter/ or solution/ goes first on the path so its modules find their own chatkit.
sys.path.insert(0, str(Path(__file__).resolve().parent / ("solution" if use_solution else "starter")))
kit: Any = importlib.import_module("chatkit")
lib: Any = importlib.import_module("providers")
sdk: Any = importlib.import_module("sdk")


def recorded_reply() -> str:
    events = kit.STREAMS["streams"]["anthropic"]["events"]
    return "".join(e["data"].get("delta", {}).get("text", "") for e in events if isinstance(e["data"], dict))


def langchain_model() -> Any:
    if not live:
        return GenericFakeChatModel(messages=iter([AIMessage(content=recorded_reply())] * 1000))
    # Install langchain and langchain-anthropic yourself first; the book does not.
    init_chat_model = importlib.import_module("langchain.chat_models").init_chat_model
    return init_chat_model(os.environ.get("LANGCHAIN_MODEL", "anthropic:claude-opus-5-5"))


def make_provider() -> Any:
    if name == "langchain":
        return lib.LangChainProvider(langchain_model())
    if name.endswith("-sdk"):
        # Offline, the SDK's own HTTP client replays the recording; live, it reads its key.
        base = name.removesuffix("-sdk")
        client = None if live else kit.recorded_http_client(base)[0]
        offline: dict[str, Any] = (
            {} if live else {"api_key": "recorded-placeholder", "http_client": client, "max_retries": 0}
        )
        if base == "anthropic":
            return sdk.AnthropicSdkProvider(anthropic.Anthropic(**offline))
        if base == "openai":
            return sdk.OpenAISdkProvider(openai.OpenAI(**offline))
        if live:
            return sdk.GeminiSdkProvider(genai.Client())
        options = types.HttpOptions(httpx_client=client)
        return sdk.GeminiSdkProvider(genai.Client(api_key="recorded-placeholder", http_options=options))
    # Offline, the recording needs no key; live, each provider reads its own variable.
    init: dict[str, Any] = {} if live else {"transport": kit.RecordedTransport(name)}
    classes = {
        "anthropic": lib.AnthropicProvider,
        "openai": lib.OpenAIProvider,
        "gemini": lib.GeminiProvider,
        "compatible": lib.CompatibleProvider,
    }
    return classes[name](**init)


provider = make_provider()
print(f"LIVE {name}" if live else f"{name}: {kit.STREAMS['provenance']}")
history: list[dict[str, str]] = []
print("you> ", end="", flush=True)
for line in sys.stdin:
    line = line.rstrip("\n")
    if line.strip() == "/quit":
        break
    if not line.strip():
        print("you> ", end="", flush=True)
        continue
    history.append({"role": "user", "content": line})
    print("model> ", end="", flush=True)
    reply = ""
    try:
        for chunk in provider.stream_chat(history):
            if chunk["type"] == "text":
                print(chunk["text"], end="", flush=True)  # print each piece as it arrives
                reply += chunk["text"]
            elif chunk["type"] == "tool_call":
                print(f"\n[tool call {chunk['name']} {chunk['arguments']}]", end="")
            else:
                result = chunk["result"]
                usage = result["usage"]
                print(f"\n[{result['stopReason']} · {usage['inputTokens']} in · {usage['outputTokens']} out]")
        history.append({"role": "assistant", "content": reply})
    except Exception as error:  # noqa: BLE001 - a chat should report and carry on
        history.pop()  # the turn failed: do not keep a question without its answer
        print(f"\nerror: {error}")
    print("you> ", end="", flush=True)
print()
