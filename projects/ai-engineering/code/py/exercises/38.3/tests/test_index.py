"""Tests for Exercise 38.3: LiteLLM Sidecar Adapter."""

from typing import Any

from bookrun.target import load

ex = load("index")


def test_successfully_connects_to_primary_model_on_initial_try() -> None:
    adapter = ex.LiteLlmSidecarAdapter("http://localhost:4000")
    res = adapter.send_chat("Hello world", model="gpt-6-luna")
    assert "gpt-6-luna" in res["reply"]
    assert res["modelUsed"] == "gpt-6-luna"
    assert res["attempts"] == 1


def test_falls_back_to_secondary_model_after_primary_retries_exhaust() -> None:
    adapter = ex.LiteLlmSidecarAdapter("http://localhost:4000")

    def mock_server(model: str, attempt: int) -> dict[str, Any]:
        if model == "claude-opus-5-5":
            return {"success": False}
        return {"success": True, "reply": "Haiku ready"}

    res = adapter.send_chat(
        "Query platform",
        model="claude-opus-5-5",
        fallback_model="claude-haiku-5-5",
        max_retries=1,
        mock_server_fn=mock_server,
    )

    assert res["modelUsed"] == "claude-haiku-5-5"
    assert res["reply"] == "Haiku ready"
    assert res["attempts"] == 3
