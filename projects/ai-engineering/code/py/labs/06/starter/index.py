from typing import Any


def compare(
    prompt: str,
    model_ids: list[str],
    call: Any,
    prices: dict[str, dict[str, float]],
) -> list[dict[str, Any]]:
    """Checkpoint 1: call every model with the prompt and return ONE row per model, in the
    order of `model_ids`. Trim the answer and collapse runs of whitespace to one space.
    costUsd = inputTokens / 1e6 * priceIn + outputTokens / 1e6 * priceOut. Each row is a dict
    with the keys model, ok, text, inputTokens, outputTokens, latencyMs, stopReason, costUsd, error.

    Checkpoint 2: a call that raises must not stop the others. Its row is
    {"model": id, "ok": False, "text": "", "inputTokens": 0, "outputTokens": 0, "latencyMs": 0,
     "stopReason": "error", "costUsd": None, "error": str(the exception)}.
    A model missing from `prices` still succeeds, with costUsd None (unknown, never 0).
    Contract: `model_ids` empty, or containing a duplicate, raises ValueError.
    """
    del prompt, model_ids, call, prices
    raise NotImplementedError("Implement lab 06 compare")


def table(rows: list[dict[str, Any]]) -> list[list[str]]:
    """Checkpoint 3: the first row is the header
    ["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"].
    Then one row of strings per result: model; "ok" or f"error: {error}"; latencyMs;
    f"{inputTokens}/{outputTokens}"; costUsd with 6 decimals, or "n/a" when None; the answer cut
    to its first 30 characters plus "…" when longer.
    A failed row shows "-" for latency, tokens and answer, and "n/a" for cost.
    Order: successful rows by ascending cost (unknown cost after known), then failed rows;
    rows that tie keep the order they were given in.
    """
    del rows
    raise NotImplementedError("Implement lab 06 table")
