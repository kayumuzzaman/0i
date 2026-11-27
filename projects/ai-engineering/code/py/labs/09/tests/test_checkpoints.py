import importlib.util
import json
import socket
from pathlib import Path
from typing import Any
from unittest.mock import Mock

import pytest

from bookrun.target import load

_module = load("index")
render_chat_template = _module.render_chat_template
read_ollama_stream = _module.read_ollama_stream
OllamaChat = _module.OllamaChat
BrowserChat = _module.BrowserChat
compare_chats = _module.compare_chats

spec = importlib.util.spec_from_file_location("chapter09_chat", Path(__file__).parents[1] / "chat.py")
assert spec and spec.loader
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
templates = helper.load_templates()

# The chat Transformers' chat-template guide renders (fact ch9-template-examples).
MISTRAL_CHAT = [
    {"role": "user", "content": "Hello, how are you?"},
    {"role": "assistant", "content": "I'm doing great. How can I help you today?"},
    {"role": "user", "content": "I'd like to show off how chat templating works!"},
]


def test_checkpoint_1_documented_strings():
    assert render_chat_template(templates["mistral"], MISTRAL_CHAT, False) == (
        "<s>[INST] Hello, how are you? [/INST]I'm doing great. How can I help you today?</s>"
        " [INST] I'd like to show off how chat templating works! [/INST]"
    )
    assert render_chat_template(templates["zephyr"], MISTRAL_CHAT, False) == (
        "<|user|>\nHello, how are you?</s>\n<|assistant|>\nI'm doing great. How can I help you today?</s>\n"
        "<|user|>\nI'd like to show off how chat templating works!</s>\n"
    )


def test_checkpoint_1_generation_prompt_only_when_asked():
    messages = [
        {"role": "system", "content": "You are a friendly chatbot."},
        {"role": "user", "content": "Hi there!"},
    ]
    assert render_chat_template(templates["chatml"], messages) == (
        "<|im_start|>system\nYou are a friendly chatbot.<|im_end|>\n"
        "<|im_start|>user\nHi there!<|im_end|>\n<|im_start|>assistant\n"
    )
    assert render_chat_template(templates["chatml"], messages, False).endswith("<|im_end|>\n")
    assert render_chat_template(templates["zephyr"], messages).endswith("<|assistant|>\n")


def test_checkpoint_1_verbatim_content_and_bad_input():
    tricky = "price is $& or $1, braces {content} and {x} and {0}"
    assert render_chat_template(templates["chatml"], [{"role": "user", "content": tricky}], False) == (
        f"<|im_start|>user\n{tricky}<|im_end|>\n"
    )
    with pytest.raises(ValueError):
        render_chat_template(templates["chatml"], [])
    with pytest.raises(ValueError):
        render_chat_template(templates["chatml"], [{"role": "tool", "content": "x"}])


def lines(*events: dict[str, Any]) -> list[str]:
    return [json.dumps(e) for e in events]


def chunk(content: str) -> dict[str, Any]:
    return {"message": {"role": "assistant", "content": content}, "done": False}


DONE = {
    "message": {"role": "assistant", "content": ""},
    "done": True,
    "done_reason": "stop",
    "eval_count": 20,
    "eval_duration": 500_000_000,
}


def test_checkpoint_2_chunks_and_final_line():
    assert read_ollama_stream(lines(chunk("Hel"), chunk(""), chunk("lo"), DONE)) == {
        "text": "Hello",
        "chunks": ["Hel", "lo"],
        "tokens": 20,
        "done_reason": "stop",
        "tokens_per_second": 40,
    }


def test_checkpoint_2_missing_numbers_are_none():
    result = read_ollama_stream(["", *lines(chunk("a"), {"done": True}), "  "])
    assert result == {
        "text": "a",
        "chunks": ["a"],
        "tokens": None,
        "done_reason": None,
        "tokens_per_second": None,
    }
    zero = read_ollama_stream(lines({"done": True, "eval_count": 5, "eval_duration": 0}))
    assert zero["tokens_per_second"] is None


def test_checkpoint_2_bad_streams():
    with pytest.raises(ValueError):
        read_ollama_stream(["{not json"])
    with pytest.raises(ValueError, match="done"):
        read_ollama_stream(lines(chunk("a")))
    with pytest.raises(ValueError, match="done"):
        read_ollama_stream([])
    with pytest.raises(ValueError):
        read_ollama_stream(lines(DONE, chunk("late")))


def test_checkpoint_3_ollama_chat():
    transport = Mock(wraps=helper.recorded_ollama_transport)
    backend = OllamaChat(transport, helper.PINNED_OLLAMA_MODEL)
    assert backend.name == f"ollama:{helper.PINNED_OLLAMA_MODEL}"
    result = backend.chat(helper.RECORDED_MESSAGES)
    transport.assert_called_once_with(
        {"model": helper.PINNED_OLLAMA_MODEL, "messages": helper.RECORDED_MESSAGES, "stream": True}
    )
    assert result["text"].startswith("Quantisation stores")
    assert result["done_reason"] == "stop"
    assert result["tokens_per_second"] == pytest.approx(40)
    with pytest.raises(ValueError, match="LIVE=1"):
        backend.chat([{"role": "user", "content": "unrecorded"}])


def test_checkpoint_3_browser_chat_loads_once():
    model = helper.RecordedBrowserModel()
    backend = BrowserChat(model, templates["chatml"], "onnx-community/Qwen2.5-0.5B-Instruct", "q4", "cpu")
    assert backend.name == "browser:onnx-community/Qwen2.5-0.5B-Instruct"
    first = backend.chat(helper.RECORDED_MESSAGES)
    backend.chat(helper.RECORDED_MESSAGES)
    assert model.loads == [("onnx-community/Qwen2.5-0.5B-Instruct", "q4", "cpu")]
    assert model.prompts[0] == (
        "<|im_start|>system\nYou are a concise assistant.<|im_end|>\n"
        "<|im_start|>user\nIn one sentence, what does quantisation do to a model?<|im_end|>\n"
        "<|im_start|>assistant\n"
    )
    assert len(first["chunks"]) > 1
    assert first["text"] == "".join(first["chunks"])
    assert first["tokens"] is None and first["done_reason"] is None and first["tokens_per_second"] is None
    backend.close()
    assert model.unloads == 1
    backend.chat(helper.RECORDED_MESSAGES)
    assert len(model.loads) == 2


def test_checkpoint_3_browser_chat_does_not_hide_errors():
    backend = BrowserChat(helper.RecordedBrowserModel(), templates["chatml"], "m")
    with pytest.raises(ValueError):
        backend.chat([])


def test_checkpoint_4_same_chat_in_order_without_network(monkeypatch: pytest.MonkeyPatch):
    def forbidden(*args: object, **kwargs: object) -> None:
        raise AssertionError("network forbidden")

    monkeypatch.setattr(socket, "socket", forbidden)
    backends = [
        OllamaChat(helper.recorded_ollama_transport, helper.PINNED_OLLAMA_MODEL),
        BrowserChat(helper.RecordedBrowserModel(), templates["chatml"], "browser-model"),
    ]
    rows = compare_chats(backends, helper.RECORDED_MESSAGES)
    assert [r["backend"] for r in rows] == [f"ollama:{helper.PINNED_OLLAMA_MODEL}", "browser:browser-model"]
    assert rows[0]["tokens"] == 18 and rows[0]["done_reason"] == "stop"
    assert rows[1]["tokens"] is None and rows[1]["done_reason"] is None
    assert all(r["text"] and r["chunk_count"] > 1 for r in rows)


def test_checkpoint_4_bad_backend_lists():
    with pytest.raises(ValueError):
        compare_chats([], helper.RECORDED_MESSAGES)
    chat = Mock()
    twin_a = Mock(chat=chat)
    twin_a.name = "same"
    twin_b = Mock(chat=chat)
    twin_b.name = "same"
    with pytest.raises(ValueError):
        compare_chats([twin_a, twin_b], helper.RECORDED_MESSAGES)
    chat.assert_not_called()


def test_recording_is_labelled_and_quantisation_data_matches_the_facts():
    assert "EXAMPLE" in helper.PROVENANCE
    facts = json.loads((Path(__file__).parents[5] / "data" / "facts.json").read_text(encoding="utf-8"))
    text: str = facts["ch9-qwen-onnx-sizes"]["value"]
    data = helper.quantisation_data()
    for file in data["onnx_files"]:
        assert f"{file['bytes']:,}" in text
    by_dtype = {f["dtype"]: f["bytes"] for f in data["onnx_files"]}
    assert by_dtype["q4"] < by_dtype["fp16"] < by_dtype["fp32"]
    assert data["weight_fraction_of_bf16"]["8"] == [0.5, 0.5]
    assert data["weight_fraction_of_bf16"]["4"] == [0.25, 0.31]
