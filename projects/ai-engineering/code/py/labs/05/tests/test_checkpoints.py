import importlib.util
from pathlib import Path
from unittest.mock import Mock

import pytest

from bookrun.target import load

summarize = load("index").summarize
spec = importlib.util.spec_from_file_location(
    "chapter05_complete", Path(__file__).parents[1] / "complete.py"
)
assert spec and spec.loader
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
complete, prompt = helper.complete, helper.PROMPT


def test_checkpoint_one():
    rows = [
        {"text": "one two", "reason": "stop"},
        {"text": "three", "reason": "stop"},
        *[{"text": "ignore me", "reason": r} for r in ["length", "refusal", "unknown"]],
        {"text": " \n ", "reason": "stop"},
    ]
    assert summarize(rows) == {"runs": 6, "completed": 2, "unique": 2, "meanWords": 1.5}


def test_checkpoint_two():
    rows = [{"text": s, "reason": "stop"} for s in [" A  tip\n", "A tip", "a tip"]]
    assert summarize(rows) == {"runs": 3, "completed": 3, "unique": 2, "meanWords": 2}
    assert rows[0]["text"] == " A  tip\n"


def test_checkpoint_three():
    assert summarize([{"text": "partial", "reason": "length"}]) == {
        "runs": 1,
        "completed": 0,
        "unique": 0,
        "meanWords": 0,
    }
    with pytest.raises(ValueError):
        summarize([])


def test_offline():
    network = Mock(side_effect=AssertionError("network forbidden"))
    rows = [
        complete(
            prompt, 64, trial, 1, env={"OPENAI_API_KEY": "unused"}, transport=network
        )
        for trial in range(5)
    ]
    assert "not model measurements" in helper.PROVENANCE
    assert summarize(rows) == {
        "runs": 5,
        "completed": 4,
        "unique": 4,
        "meanWords": 5.75,
    }
    network.assert_not_called()
    with pytest.raises(ValueError, match="LIVE=1 BACKEND=ollama"):
        complete("different", 64, 0, env={}, transport=network)


def test_ollama_contract():
    network = Mock(
        return_value={"response": "partial", "done": True, "done_reason": "length"}
    )
    env = {"LIVE": "1", "BACKEND": "ollama", "OLLAMA_MODEL": "installed-test"}
    assert complete(prompt, 64, 0, 0.2, env=env, transport=network) == {
        "text": "partial",
        "reason": "length",
    }
    network.assert_called_once_with(
        "http://127.0.0.1:11434/api/generate",
        {
            "model": "installed-test",
            "prompt": prompt,
            "stream": False,
            "options": {"num_predict": 64, "temperature": 0.2},
        },
        {},
    )


def test_provider_contract_and_opt_in():
    network = Mock(
        return_value={
            "choices": [{"message": {"refusal": "No"}, "finish_reason": "stop"}]
        }
    )
    env = {
        "LIVE": "1",
        "BACKEND": "openai",
        "OPENAI_MODEL": "account-test",
        "OPENAI_API_KEY": "test-only",
    }
    assert complete(prompt, 64, 0, env=env, transport=network) == {
        "text": "",
        "reason": "refusal",
    }
    network.assert_called_once_with(
        "https://api.openai.com/v1/chat/completions",
        {
            "model": "account-test",
            "messages": [{"role": "user", "content": prompt}],
            "max_completion_tokens": 64,
            "store": False,
        },
        {"Authorization": "Bearer test-only"},
    )
    with pytest.raises(ValueError, match="omit temperature"):
        complete(prompt, 64, 0, 1, env=env, transport=network)
    with pytest.raises(ValueError, match="BACKEND"):
        complete(prompt, 64, 0, env={"LIVE": "1"}, transport=network)


def test_local_route_defaults_to_pinned_model():
    network = Mock(return_value={"response": "ok", "done": True})
    complete(prompt, 64, 0, env={"LIVE": "1", "BACKEND": "ollama"}, transport=network)
    complete(
        prompt,
        64,
        0,
        env={"LIVE": "1", "BACKEND": "ollama", "OLLAMA_MODEL": "other:1b"},
        transport=network,
    )
    models = [c.args[1]["model"] for c in network.call_args_list]
    assert models == [helper.PINNED_OLLAMA_MODEL, "other:1b"]
    assert helper.PINNED_OLLAMA_MODEL == "llama3.2:1b"


def test_recorded_model_is_the_backend_actually_used():
    both = {"OLLAMA_MODEL": "local:1b", "OPENAI_MODEL": "account-test"}
    assert helper.live_model({**both, "BACKEND": "openai"}) == "account-test"
    assert helper.live_model({**both, "BACKEND": "ollama"}) == "local:1b"
    assert helper.live_model({"BACKEND": "ollama"}) == helper.PINNED_OLLAMA_MODEL
    with pytest.raises(ValueError):
        helper.live_model({"BACKEND": "openai"})
    with pytest.raises(ValueError, match="BACKEND"):
        helper.live_model({})


def test_errors_not_retried():
    env = {"LIVE": "1", "BACKEND": "ollama", "OLLAMA_MODEL": "test"}
    invalid = Mock(return_value={"response": "x", "done": False})
    with pytest.raises(ValueError, match="envelope"):
        complete(prompt, 64, 0, env=env, transport=invalid)
    assert invalid.call_count == 1
    failed = Mock(side_effect=RuntimeError("offline"))
    with pytest.raises(RuntimeError, match="offline"):
        complete(prompt, 64, 0, env=env, transport=failed)
    assert failed.call_count == 1
    with pytest.raises(ValueError, match="invalid request"):
        complete(prompt, 257, 0, env=env, transport=failed)
    assert failed.call_count == 1
