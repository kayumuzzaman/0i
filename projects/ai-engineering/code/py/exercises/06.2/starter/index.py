from typing import Any


def choose_models(
    models: list[dict[str, Any]],
    licences: dict[str, dict[str, Any]],
    options: dict[str, Any],
) -> list[dict[str, Any]]:
    """Returns the models that pass every limit, in their original order. A limit on a value
    that is None (not confirmed) rejects the model: unknown is not "fine".

    YOUR CHANGE: add the licence filter. With `options["commercialOnly"] is True`, keep a
    model only when its licence is in `licences` AND that entry's `commercial` is exactly
    `True`. A `None` (not confirmed), a `False`, or a licence missing from the table all mean
    "not permitted". Without the option (or with False) behaviour is unchanged. Do not
    modify the inputs.
    """
    del licences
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
        kept.append(m)
    return kept
