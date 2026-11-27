"""Chapter 9, section 9.6: the browser-model shape from the page, plus a
recording-backed implementation so the snippet runs offline with no WebGPU, no
download and no browser.
"""

import json
from collections.abc import Iterable
from pathlib import Path
from typing import Protocol

DATA = (
    Path(__file__).resolve().parents[4]
    / "assets"
    / "data"
    / "chapter09-recording.json"
)
recording = json.loads(DATA.read_text(encoding="utf-8"))
reply = "".join(
    json.loads(line)["message"]["content"]
    for line in recording["ollama_lines"]
    if not json.loads(line).get("done")
)


# region shape
class BrowserModel(Protocol):
    def load(self, model_id: str, dtype: str | None = None, device: str | None = None) -> None: ...

    def generate(self, prompt: str) -> Iterable[str]: ...

    def unload(self) -> None: ...
# endregion shape


class RecordedBrowserModel:
    def __init__(self) -> None:
        self.loaded = False

    def load(
        self,
        model_id: str,
        dtype: str | None = None,
        device: str | None = None,
    ) -> None:
        self.loaded = True

    def generate(self, prompt: str) -> Iterable[str]:
        return iter(reply)

    def unload(self) -> None:
        self.loaded = False


model: BrowserModel = RecordedBrowserModel()
model.load("onnx-community/Qwen2.5-0.5B-Instruct", "q4", "webgpu")
text = "".join(
    model.generate("In one sentence, what does quantisation do to a model?")
)
model.unload()
print(f"EXAMPLE: {text}")
