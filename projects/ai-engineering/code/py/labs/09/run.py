import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

HERE = Path(__file__).resolve().parent


def _load(name: str, path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


args = sys.argv[1:]
if any(a != "--solution" for a in args) or len(args) > 1:
    raise SystemExit("usage: run.py [--solution]")
chat = _load("chapter09_chat", HERE / "chat.py")
lab: Any = _load("chapter09_lab", HERE / ("solution" if args else "starter") / "index.py")

live = os.environ.get("LIVE") == "1"
ollama_model = os.environ.get("OLLAMA_MODEL", chat.PINNED_OLLAMA_MODEL)
if live:
    side = "transformers on this machine" if os.environ.get("LOCAL_MODEL") == "transformers" else "the recording"
    print(f"LIVE ollama: {ollama_model}; the local-model side uses {side}")
else:
    print(chat.PROVENANCE)
# LIVE=1 LOCAL_MODEL=transformers runs the Hugging Face model on this machine (downloads it, needs
# `pip install transformers torch`); otherwise the local-model side replays the recording.
use_transformers = live and os.environ.get("LOCAL_MODEL") == "transformers"
local_model_id = "Qwen/Qwen2.5-0.5B-Instruct" if use_transformers else "onnx-community/Qwen2.5-0.5B-Instruct"
backends = [
    lab.OllamaChat(chat.live_ollama_transport() if live else chat.recorded_ollama_transport, ollama_model),
    lab.BrowserChat(
        chat.TransformersModel() if use_transformers else chat.RecordedBrowserModel(),
        chat.load_templates()["chatml"],
        local_model_id,
    ),
]
try:
    for row in lab.compare_chats(backends, chat.RECORDED_MESSAGES):
        tokens = "-" if row["tokens"] is None else row["tokens"]
        done = "-" if row["done_reason"] is None else row["done_reason"]
        print(f"{row['backend']}  chunks={row['chunk_count']}  tokens={tokens}  done={done}")
        print(f"  {row['text']}")
except (ValueError, RuntimeError) as error:
    print(error, file=sys.stderr)
    raise SystemExit(2) from error
