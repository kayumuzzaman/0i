"""Tests for Exercise 38.3: LiteLLM Sidecar Adapter."""

from typing import Any

from bookrun.target import load

ex = load("index")


def test_successfully_connects_to_primary_model_on_initial_try() -> None:
    adapter = ex.LiteLlmSidecarAdapter("http://localhost:4000")
    res = adapter.send_chat("Hello world", model="gpt-4o")
    assert "gpt-4o" in res["reply"]
    assert res["modelUsed"] == "gpt-4o"
    assert res["attempts"] == 1


def test_falls_back_to_secondary_model_after_primary_retries_exhaust() -> None:
    adapter = ex.LiteLlmSidecarAdapter("http://localhost:4000")

    def mock_server(model: str, attempt: int) -> dict[str, Any]:
        if model == "claude-3-opus":
            return {"success": False}
        return {"success": True, "reply": "Haiku ready"}

    res = adapter.send_chat(
        "Query platform",
        model="claude-3-opus",
        fallback_model="claude-3-haiku",
        max_retries=1,
        mock_server_fn=mock_server,
    )

    assert res["modelUsed"] == "claude-3-haiku"
    assert res["reply"] == "Haiku ready"
    assert res["attempts"] == 3
