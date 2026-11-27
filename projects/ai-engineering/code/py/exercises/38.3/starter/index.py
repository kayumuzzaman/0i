"""Exercise 38.3 Starter: LiteLLM Sidecar Client Adapter with Fallbacks."""

from collections.abc import Callable
from typing import Any


class LiteLlmSidecarAdapter:
    def __init__(self, sidecar_endpoint: str) -> None:
        self.sidecar_endpoint = sidecar_endpoint

    def send_chat(
        self,
        prompt: str,
        model: str,
        fallback_model: str | None = None,
        max_retries: int = 2,
        mock_server_fn: Callable[[str, int], dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        # TODO: Implement retry loop with fallback model
        raise NotImplementedError("Not implemented")
