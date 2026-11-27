from unittest.mock import Mock, call

import pytest

from bookrun.target import load

recover = load("index").recover
GOOD = '{"answer":"Keep sources.","sources":["doc-7"]}'


def test_complete():
    complete = Mock(return_value={"text": GOOD, "reason": "stop"})
    assert recover(complete, 32, 128) == {
        "answer": "Keep sources.",
        "sources": ["doc-7"],
    }
    complete.assert_called_once_with(32)


def test_regenerate_with_cap():
    complete = Mock(
        side_effect=[
            {"text": '{"answer":"Wrong prefix', "reason": "length"},
            {"text": GOOD, "reason": "stop"},
        ]
    )
    assert recover(complete, 40, 60)["answer"] == "Keep sources."
    assert complete.call_args_list == [call(40), call(60)]


def test_parseable_but_incomplete_and_retry_bound():
    complete = Mock(return_value={"text": GOOD, "reason": "length"})
    with pytest.raises(ValueError, match="truncated"):
        recover(complete, 32, 128)
    assert complete.call_count == 2
    complete.reset_mock()
    with pytest.raises(ValueError, match="truncated"):
        recover(complete, 32, 32)
    assert complete.call_count == 1


def test_other_reasons_and_transport():
    for reason in ["refusal", "content_filter", "tool_calls", "unknown", ""]:
        complete = Mock(return_value={"text": GOOD, "reason": reason})
        with pytest.raises(ValueError):
            recover(complete, 32, 64)
        assert complete.call_count == 1
    failed = Mock(side_effect=RuntimeError("transport"))
    with pytest.raises(RuntimeError, match="transport"):
        recover(failed, 32, 64)
    assert failed.call_count == 1


def test_bad_schema_never_repaired():
    for text in [
        '{"answer":',
        "null",
        "[]",
        '{"answer":"ok"}',
        '{"answer":" ","sources":["a"]}',
        '{"answer":"ok","sources":[]}',
        '{"answer":"ok","sources":[7]}',
        '{"answer":"ok","sources":[" "]}',
        '{"answer":"ok","sources":["a"],"extra":true}',
    ]:
        complete = Mock(return_value={"text": text, "reason": "stop"})
        with pytest.raises(ValueError):
            recover(complete, 32, 64)
        assert complete.call_count == 1


def test_bad_budget_before_call():
    complete = Mock()
    for initial, ceiling in [(0, 64), (65, 64), (1.5, 64), (1, float("inf"))]:
        with pytest.raises(ValueError):
            recover(complete, initial, ceiling)
    complete.assert_not_called()
