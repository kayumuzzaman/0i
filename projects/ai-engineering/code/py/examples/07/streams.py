"""One reply, four wire formats: replay each EXAMPLE recording through its provider."""

import importlib
import sys
from pathlib import Path
from typing import Any

# The lab's reference providers import their sibling chatkit module.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "labs" / "07" / "solution"))
kit: Any = importlib.import_module("chatkit")
lib: Any = importlib.import_module("providers")

ask = [{"role": "user", "content": kit.STREAMS["prompt"]}]


def init(name: str) -> dict[str, Any]:
    return {"transport": kit.RecordedTransport(name)}


providers = [
    lib.AnthropicProvider(**init("anthropic")),
    lib.OpenAIProvider(**init("openai")),
    lib.GeminiProvider(**init("gemini")),
    lib.CompatibleProvider(**init("compatible")),
]

for provider in providers:
    # region consume
    pieces = 0
    final: Any = None
    for chunk in provider.stream_chat(ask):
        if chunk["type"] == "text":
            pieces += 1
        elif chunk["type"] == "done":
            final = chunk
    # endregion consume
    recording = kit.STREAMS["streams"][provider.id]
    events = sum(1 for _ in kit.parse_sse([kit.to_sse(recording["events"])]))
    r = final["result"]
    print(
        f"{provider.id:<10} {events:>2} events  {pieces} text pieces  "
        f"stop {r['stopReason']} ({r['providerStopReason']})  "
        f"in {r['usage']['inputTokens']} out {r['usage']['outputTokens']}"
    )
