"""The same request options, filtered per model: what is sent and what is left out."""

import importlib
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "labs" / "07" / "solution"))
kit: Any = importlib.import_module("chatkit")

options = {"temperature": 0.2, "topP": 0.9, "reasoningEffort": "high"}
for model in kit.MODELS:
    settings = dict(kit.accepted_settings(model, options))
    dropped = settings.pop("dropped")
    shown = " ".join(f"{key}={value}" for key, value in settings.items())
    print(f"{model:<18} sent: {shown or '-':<36} dropped: {', '.join(dropped) or '-'}")
