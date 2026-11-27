import json
import re
import runpy
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples" / "04"
TOKENIZER = runpy.run_path(str(EXAMPLES / "tokenizer.py"))
BUILD = runpy.run_path(str(EXAMPLES / "build_vocab.py"))
VOCAB = TOKENIZER["load_vocab"]()
count_tokens = TOKENIZER["count_tokens"]


def test_count_tokens_edge_cases() -> None:
    assert count_tokens("", VOCAB) == 0
    for text in ["🦊", "👩🏽‍💻", "日本語のテキスト", "混合 text 和 emoji 🎉", "x" * 100_000]:
        count = count_tokens(text, VOCAB)
        assert type(count) is int and count > 0, text
    # Byte fallback: an unseen character still encodes, at most one token per UTF-8 byte.
    assert count_tokens("🦊", VOCAB) <= len("🦊".encode())
    long_text = ("Tokens are pieces of text. 日本語 🎉 " * 3_000)[:100_000]
    start = time.perf_counter()
    assert count_tokens(long_text, VOCAB) > 0
    assert time.perf_counter() - start < 5


def test_lone_surrogates_count_like_the_browser() -> None:
    # TextEncoder turns a lone surrogate into U+FFFD; the Python track does the same.
    assert count_tokens("a\ud800b", VOCAB) == count_tokens("a\ufffdb", VOCAB)


def test_encoding_round_trips_and_merges_common_words() -> None:
    encode, decode = TOKENIZER["encode"], TOKENIZER["decode"]
    for text in ["", "The tokens", "日本語 🦊 and code: x = 42;", "a\n\n  b"]:
        assert decode(encode(text, VOCAB), VOCAB) == text
    assert count_tokens(" the", VOCAB) == 1
    assert count_tokens(" the the the", VOCAB) == 3
    # Without its leading space the same word is two pieces.
    assert count_tokens("the", VOCAB) == 2


def test_count_rejects_non_strings() -> None:
    with pytest.raises(TypeError):
        count_tokens(None, VOCAB)


def test_shipped_vocabulary_is_reproducible_and_labelled() -> None:
    assert VOCAB["merges"] == BUILD["train"](VOCAB["corpus"], VOCAB["pattern"], BUILD["MERGES"])
    assert "teaching tokenizer" in VOCAB["provenance"].lower()
    assert "not any provider" in VOCAB["provenance"].lower()


@pytest.mark.parametrize("name", ["tokenizer", "attention", "loop"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(EXAMPLES / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (EXAMPLES / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "examples" / "04" / f"{name}.txt").read_text()


def test_playground_prices_and_loop_mirror_the_code() -> None:
    data = (ROOT.parents[1] / "assets" / "data" / "chapter04-playgrounds.js").read_text()
    rows = re.findall(
        r'fact: "([^"]+)", checked: "([^"]+)", inputPerMTok: ([\d.]+), outputPerMTok: ([\d.]+)',
        data,
    )
    prices = runpy.run_path(str(ROOT / "labs" / "04" / "prices.py"))["PRICES"]
    assert [(f, c, float(i), float(o)) for f, c, i, o in rows] == [
        (p["fact"], p["checked"], float(p["input_per_mtok"]), float(p["output_per_mtok"]))
        for p in prices
    ]
    loop = runpy.run_path(str(EXAMPLES / "loop.py"))
    for token, scores in loop["TABLE"].items():
        assert f'"{token}": {json.dumps(scores)}' in data, token


def test_lab_report_matches_its_recording_and_the_typescript_track() -> None:
    lab = ROOT / "labs" / "04"
    result = subprocess.run(
        [sys.executable, str(lab / "run.py"), "--solution"],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (lab / "run.txt").read_text()
    assert result.stdout == expected
    assert expected == (ROOT.parent / "ts" / "labs" / "04" / "run.txt").read_text()
