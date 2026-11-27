from typing import Any
from unittest.mock import Mock

import pytest

from bookrun.target import load

Conversation = load("index").Conversation


def reply(id: str, *texts: str) -> dict[str, Any]:
    return {
        "id": id,
        "status": "completed",
        "output": [
            {"type": "reasoning", "id": "rs_1", "summary": []},
            {
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": t} for t in texts],
            },
        ],
    }


def test_first_turn_stores_and_sends_no_previous_id() -> None:
    post = Mock(return_value=reply("resp_1", "Hello!"))
    chat = Conversation(post, "gpt-6.2-astra", "Be brief.")
    assert chat.send("Hi") == "Hello!"
    post.assert_called_once_with(
        {"model": "gpt-6.2-astra", "input": "Hi", "store": True, "instructions": "Be brief."}
    )
    assert chat.response_id == "resp_1"


def test_later_turns_chain_and_resend_instructions() -> None:
    post = Mock(side_effect=[reply("resp_1", "Hello!"), reply("resp_2", "Pin it.")])
    chat = Conversation(post, "gpt-6.2-astra", "Be brief.")
    chat.send("Hi")
    assert chat.send("Why pin a model?") == "Pin it."
    assert post.call_args_list[1].args[0] == {
        "model": "gpt-6.2-astra",
        "input": "Why pin a model?",
        "store": True,
        "instructions": "Be brief.",
        "previous_response_id": "resp_1",
    }
    assert chat.response_id == "resp_2"


def test_leaves_instructions_out_when_there_are_none() -> None:
    post = Mock(return_value=reply("resp_1", "Hello!"))
    Conversation(post, "m").send("Hi")
    post.assert_called_once_with({"model": "m", "input": "Hi", "store": True})


def test_joins_output_text_parts_and_skips_reasoning() -> None:
    post = Mock(return_value=reply("resp_1", "Pin ", "the ID."))
    assert Conversation(post, "m").send("Hi") == "Pin the ID."


def test_rejects_blank_input_without_calling_the_api() -> None:
    post = Mock(return_value=reply("resp_1", "x"))
    with pytest.raises(ValueError):
        Conversation(post, "m").send("   ")
    post.assert_not_called()


def test_unfinished_response_names_its_status_and_keeps_the_chain() -> None:
    post = Mock(side_effect=[reply("resp_1", "Hello!"), {**reply("resp_2", "Pin"), "status": "incomplete"}])
    chat = Conversation(post, "m")
    chat.send("Hi")
    with pytest.raises(ValueError, match="incomplete"):
        chat.send("More")
    assert chat.response_id == "resp_1"


def test_response_without_an_id_is_an_error() -> None:
    post = Mock(return_value={"status": "completed", "output": []})
    with pytest.raises(ValueError):
        Conversation(post, "m").send("Hi")


def test_reset_starts_a_new_chain() -> None:
    post = Mock(return_value=reply("resp_1", "Hello!"))
    chat = Conversation(post, "m")
    chat.send("Hi")
    chat.reset()
    assert chat.response_id is None
    chat.send("Hi again")
    assert "previous_response_id" not in post.call_args_list[1].args[0]


def test_api_error_propagates_unchanged_and_is_not_retried() -> None:
    failure = RuntimeError("HTTP 429")
    post = Mock(side_effect=failure)
    with pytest.raises(RuntimeError) as error:
        Conversation(post, "m").send("Hi")
    assert error.value is failure
    assert post.call_count == 1
