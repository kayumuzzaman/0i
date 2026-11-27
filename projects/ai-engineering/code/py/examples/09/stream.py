"""EXAMPLE: four lines in the shape of Ollama's /api/chat stream (stream defaults to true and returns one
JSON object per line; the last has done, done_reason, eval_count and eval_duration in nanoseconds).
The words and numbers are authored, not a model's output."""

import json
from typing import Any

lines = [
    '{"message":{"role":"assistant","content":"Weights"},"done":false}',
    '{"message":{"role":"assistant","content":" in"},"done":false}',
    '{"message":{"role":"assistant","content":" fewer bits."},"done":false}',
    '{"message":{"role":"assistant","content":""},"done":true,"done_reason":"stop","eval_count":4,"eval_duration":100000000}',
]

# region parse
text = ""
final: dict[str, Any] | None = None
for line in lines:
    event = json.loads(line)
    if event["done"]:
        final = event
    else:
        text += event["message"]["content"]
if final is None:
    raise ValueError("stream ended before a done line")
tokens_per_second = final["eval_count"] / (final["eval_duration"] / 1e9)  # the duration is in nanoseconds
# endregion parse

print(f"text: {text}")
print(f"done_reason: {final['done_reason']}")
print(f"tokens: {final['eval_count']}")
print(f"speed: {tokens_per_second:.1f} tokens per second")
