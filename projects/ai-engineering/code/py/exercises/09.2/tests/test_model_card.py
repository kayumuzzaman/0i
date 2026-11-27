from typing import Any
from unittest.mock import Mock

import pytest

from bookrun.target import load

_module = load("index")
parse_model_card = _module.parse_model_card
fetch_model_card = _module.fetch_model_card

# Field names follow what the Hub API returned on 2026-11-19 (fact ch9-hf-hub-api). EXAMPLE values.
RAW: dict[str, Any] = {
    "id": "example-org/tiny-chat",
    "pipeline_tag": "text-generation",
    "tags": ["transformers", "chat"],
    "downloads": 1200,
    "likes": 7,
    "cardData": {"license": "apache-2.0"},
    "siblings": [{"rfilename": "ignored.txt"}],
}


def test_maps_the_hub_fields_onto_a_card():
    assert parse_model_card(RAW) == {
        "id": "example-org/tiny-chat",
        "task": "text-generation",
        "license": "apache-2.0",
        "tags": ["transformers", "chat"],
        "downloads": 1200,
        "likes": 7,
    }


def test_absent_fields_and_tag_copy():
    card = parse_model_card({"id": "a/b", "downloads": 0, "likes": 0})
    assert card == {"id": "a/b", "task": None, "license": None, "tags": [], "downloads": 0, "likes": 0}
    tags = ["x"]
    copy = parse_model_card({**RAW, "tags": tags})
    copy["tags"].append("y")
    assert tags == ["x"]
    assert parse_model_card({**RAW, "cardData": {"license": 7}})["license"] is None
    assert parse_model_card({**RAW, "cardData": "apache-2.0"})["license"] is None


def test_rejects_malformed_json():
    for bad in (None, "text", 3, [], [RAW]):
        with pytest.raises(ValueError):
            parse_model_card(bad)
    for model_id in (None, 3, "", "  "):
        with pytest.raises(ValueError):
            parse_model_card({**RAW, "id": model_id})
    for field, value in (("pipeline_tag", 7), ("tags", "chat"), ("tags", ["ok", 3])):
        with pytest.raises(ValueError):
            parse_model_card({**RAW, field: value})
    for n in (None, "5", -1, 1.5, float("nan"), True, 2**53):
        for field in ("downloads", "likes"):
            with pytest.raises(ValueError):
                parse_model_card({**RAW, field: n})
    missing = {k: v for k, v in RAW.items() if k != "likes"}
    with pytest.raises(ValueError):
        parse_model_card(missing)


def test_fetches_the_documented_url_once():
    get_json = Mock(return_value=RAW)
    assert fetch_model_card("example-org/tiny-chat", get_json)["likes"] == 7
    get_json.assert_called_once_with("https://huggingface.co/api/models/example-org/tiny-chat")


def test_bad_id_is_rejected_before_any_request():
    get_json = Mock(return_value=RAW)
    for model_id in ("", "noslash", "a/b/c", "/b", "a/", "../x", "a/..", "a b/c", "a/b?x=1", "a/b#c", "-a/b", "a/b\n"):
        with pytest.raises(ValueError):
            fetch_model_card(model_id, get_json)
    get_json.assert_not_called()


def test_request_failure_passes_through_and_bad_body_is_rejected():
    failure = RuntimeError("offline")
    with pytest.raises(RuntimeError) as caught:
        fetch_model_card("a/b", Mock(side_effect=failure))
    assert caught.value is failure
    with pytest.raises(ValueError):
        fetch_model_card("a/b", Mock(return_value={"id": "a/b"}))
