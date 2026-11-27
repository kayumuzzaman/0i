from bookrun.target import load

target = load("index")
buffer_lines, print_stream = target.buffer_lines, target.print_stream


def lines(pieces: list[str]) -> list[str]:
    return list(buffer_lines(iter(pieces)))


def test_joins_pieces_and_flushes_the_rest() -> None:
    assert lines(["Hel", "lo\nWor", "ld\n", "!"]) == ["Hello\n", "World\n", "!"]


def test_splits_a_piece_with_several_lines_keeping_blank_lines() -> None:
    assert lines(["a\nb\n\nc"]) == ["a\n", "b\n", "\n", "c"]


def test_never_yields_an_empty_string() -> None:
    assert lines([]) == []
    assert lines(["", "x\n", ""]) == ["x\n"]
    assert lines(["", ""]) == []


def test_keeps_every_character_including_a_trailing_newline() -> None:
    pieces = ["Pin", "ning a model\nID keeps", " behaviour\n"]
    out = lines(pieces)
    assert "".join(out) == "".join(pieces)
    assert out == ["Pinning a model\n", "ID keeps behaviour\n"]


def test_print_stream_writes_whole_lines() -> None:
    written: list[str] = []
    print_stream(iter(["one", " two\nthr", "ee"]), written.append)
    assert written == ["one two\n", "three"]
