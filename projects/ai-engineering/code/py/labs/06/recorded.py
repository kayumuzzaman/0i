import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

Reply = dict[str, Any]  # text, inputTokens, outputTokens, latencyMs, stopReason
Call = Callable[[str, str], Reply]
Prices = dict[str, dict[str, float]]

_RECORDING = json.loads(
    (
        Path(__file__).resolve().parents[4]
        / "assets"
        / "data"
        / "chapter06-lab-recording.json"
    ).read_text()
)
PROMPT: str = _RECORDING["prompt"]
PROVENANCE: str = _RECORDING["provenance"]
# The EXAMPLE prices, in USD per million tokens, for the recorded model names.
PRICES: Prices = {
    model_id: {"priceIn": m["priceIn"], "priceOut": m["priceOut"]}
    for model_id, m in _RECORDING["models"].items()
}


def recorded_call(model_id: str, prompt: str) -> Reply:
    """Replays a recording. It never touches the network: to compare real models, pass your own
    `Call` (Chapter 7 covers provider SDKs) and the real prices from your provider's page."""
    entry = _RECORDING["models"].get(model_id)
    if entry is None:
        raise ValueError(f"no recording for model {model_id}")
    if prompt != PROMPT:
        raise ValueError("no recording for this prompt")
    if "error" in entry:
        raise RuntimeError(entry["error"])
    return dict(entry["reply"])
