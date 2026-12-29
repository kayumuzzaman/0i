"""Tests for Exercise 37.1: SSE Protocol Encoder and Parser."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_encodes_structured_sse_message() -> None:
    codec = ex_mod.SseCodec()
    encoded = codec.encode(
        ex_mod.SseMessage(
            id="42",
            event="text-delta",
            data='{"text":"Hello"}',
        )
    )
    assert encoded == 'id: 42\nevent: text-delta\ndata: {"text":"Hello"}\n\n'


def test_handles_multiline_data_payload() -> None:
    codec = ex_mod.SseCodec()
    encoded = codec.encode(
        ex_mod.SseMessage(
            event="log",
            data="line 1\nline 2",
        )
    )
    assert encoded == "event: log\ndata: line 1\ndata: line 2\n\n"


def test_parses_raw_sse_chunks() -> None:
    codec = ex_mod.SseCodec()
    raw = (
        "id: 1\n"
        "event: start\n"
        'data: {"ready":true}\n\n'
        "id: 2\n"
        "event: text-delta\n"
        'data: {"text":"Welcome"}\n\n'
    )
    parsed = codec.parse(raw)
    assert len(parsed) == 2

    assert parsed[0].id == "1"
    assert parsed[0].event == "start"
    assert parsed[0].data == '{"ready":true}'

    assert parsed[1].id == "2"
    assert parsed[1].event == "text-delta"
    assert parsed[1].data == '{"text":"Welcome"}'


def test_keeps_spaces_in_data_and_skips_comments() -> None:
    codec = ex_mod.SseCodec()
    parsed = codec.parse(": keep-alive\n\ndata:  two\ndata: end \n\n")
    assert len(parsed) == 1
    assert parsed[0].data == " two\nend "
