from typing import Any


def choose_models(
    models: list[dict[str, Any]],
    licences: dict[str, dict[str, Any]],
    options: dict[str, Any],
) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    for m in models:
        if "maxPriceOut" in options and (
            m["priceOut"] is None or m["priceOut"] > options["maxPriceOut"]
        ):
            continue
        if "minContext" in options and (
            m["contextWindow"] is None or m["contextWindow"] < options["minContext"]
        ):
            continue
        if (
            options.get("commercialOnly") is True
            and licences.get(m["licence"], {}).get("commercial") is not True
        ):
            continue
        kept.append(m)
    return kept
