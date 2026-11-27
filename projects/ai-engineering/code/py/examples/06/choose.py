import json
from pathlib import Path
from typing import Any

CATALOGUE = (
    Path(__file__).resolve().parents[4] / "assets" / "data" / "chapter06-catalogue.json"
)
data: dict[str, Any] = json.loads(CATALOGUE.read_text())
models: list[dict[str, Any]] = data["models"]
licences: dict[str, dict[str, Any]] = data["licences"]


# region choose
# Hard limits first, then rank. A value the provider page did not confirm (None)
# fails a limit on that value: unknown is not the same as "fine".
def choose(
    min_context: int, max_price_out: float, permissive_only: bool
) -> list[dict[str, Any]]:
    found = [
        m
        for m in models
        if m["contextWindow"] is not None
        and m["contextWindow"] >= min_context
        and m["priceOut"] is not None
        and m["priceOut"] <= max_price_out
        and (
            not permissive_only
            or licences.get(m["licence"], {}).get("commercial") is True
        )
    ]
    return sorted(found, key=lambda m: (m["priceOut"], m["id"]))


# endregion choose

for min_context, max_price_out, permissive_only in [
    (200_000, 5, False),
    (200_000, 5, True),
    (2_000_000, 100, False),
]:
    found = choose(min_context, max_price_out, permissive_only)
    print(
        f"context >= {min_context}, output <= ${max_price_out}/M, permissive only: {str(permissive_only).lower()}"
    )
    print(f"  {', '.join(m['id'] for m in found) if found else 'none'}")
