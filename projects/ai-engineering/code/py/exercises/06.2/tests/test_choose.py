import copy
from typing import Any

from bookrun.target import load

choose_models = load("index").choose_models

LICENCES = {
    "apache-2.0": {"commercial": True},
    "api-only": {"commercial": None},
    "research-only": {"commercial": False},
}


def m(
    id: str, licence: str, price_out: float | None, context_window: int | None
) -> dict[str, Any]:
    return {
        "id": id,
        "licence": licence,
        "priceOut": price_out,
        "contextWindow": context_window,
    }


MODELS = [
    m("a", "apache-2.0", 1, 128_000),
    m("b", "api-only", 0.5, 1_000_000),
    m("c", "research-only", 0.2, 64_000),
    m("d", "not-in-table", 0.3, 200_000),
    m("e", "apache-2.0", None, 262_144),
    m("f", "apache-2.0", 4, None),
]


def ids(models: list[dict[str, Any]]) -> list[str]:
    return [x["id"] for x in models]


def test_without_the_option_keeps_every_model_that_passes_the_limits_in_order():
    assert ids(choose_models(MODELS, LICENCES, {})) == ["a", "b", "c", "d", "e", "f"]
    assert ids(choose_models(MODELS, LICENCES, {"maxPriceOut": 1})) == [
        "a",
        "b",
        "c",
        "d",
    ]
    assert ids(choose_models(MODELS, LICENCES, {"minContext": 200_000})) == [
        "b",
        "d",
        "e",
    ]


def test_commercial_only_keeps_licences_confirmed_to_allow_commercial_use():
    assert ids(choose_models(MODELS, LICENCES, {"commercialOnly": True})) == [
        "a",
        "e",
        "f",
    ]


def test_commercial_only_false_is_the_same_as_leaving_it_out():
    assert ids(choose_models(MODELS, LICENCES, {"commercialOnly": False})) == ids(
        choose_models(MODELS, LICENCES, {})
    )


def test_unknown_and_unlisted_licences_are_not_permitted():
    out = ids(choose_models(MODELS, LICENCES, {"commercialOnly": True}))
    assert "b" not in out  # commercial: None
    assert "c" not in out  # commercial: False
    assert "d" not in out  # licence key missing from the table


def test_combines_with_the_price_and_context_limits():
    options = {"commercialOnly": True, "maxPriceOut": 2, "minContext": 100_000}
    assert ids(choose_models(MODELS, LICENCES, options)) == ["a"]


def test_does_not_modify_its_input():
    before = copy.deepcopy(MODELS)
    choose_models(MODELS, LICENCES, {"commercialOnly": True})
    assert MODELS == before
