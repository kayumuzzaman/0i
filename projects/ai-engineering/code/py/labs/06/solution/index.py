from typing import Any


def compare(
    prompt: str,
    model_ids: list[str],
    call: Any,
    prices: dict[str, dict[str, float]],
) -> list[dict[str, Any]]:
    if not model_ids:
        raise ValueError("model_ids must not be empty")
    if len(set(model_ids)) != len(model_ids):
        raise ValueError("model_ids must not repeat a model")
    rows: list[dict[str, Any]] = []
    for model in model_ids:
        try:
            r = call(model, prompt)
        except Exception as error:  # noqa: BLE001 - one bad model must not stop the comparison
            rows.append(
                {
                    "model": model,
                    "ok": False,
                    "text": "",
                    "inputTokens": 0,
                    "outputTokens": 0,
                    "latencyMs": 0,
                    "stopReason": "error",
                    "costUsd": None,
                    "error": str(error),
                }
            )
            continue
        price = prices.get(model)
        rows.append(
            {
                "model": model,
                "ok": True,
                "text": " ".join(r["text"].split()),
                "inputTokens": r["inputTokens"],
                "outputTokens": r["outputTokens"],
                "latencyMs": r["latencyMs"],
                "stopReason": r["stopReason"],
                "costUsd": None
                if price is None
                else r["inputTokens"] / 1e6 * price["priceIn"]
                + r["outputTokens"] / 1e6 * price["priceOut"],
                "error": None,
            }
        )
    return rows


def table(rows: list[dict[str, Any]]) -> list[list[str]]:
    def rank(r: dict[str, Any]) -> int:
        return 2 if not r["ok"] else 1 if r["costUsd"] is None else 0

    ordered = sorted(
        enumerate(rows),
        key=lambda x: (rank(x[1]), x[1]["costUsd"] if rank(x[1]) == 0 else 0, x[0]),
    )
    out = [["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"]]
    for _, r in ordered:
        if not r["ok"]:
            out.append([r["model"], f"error: {r['error']}", "-", "-", "n/a", "-"])
            continue
        text = r["text"]
        out.append(
            [
                r["model"],
                "ok",
                str(r["latencyMs"]),
                f"{r['inputTokens']}/{r['outputTokens']}",
                "n/a" if r["costUsd"] is None else f"{r['costUsd']:.6f}",
                text[:30] + "…" if len(text) > 30 else text,
            ]
        )
    return out
