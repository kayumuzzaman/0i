"""Exercise 38.3 Solution: LiteLLM Sidecar Client Adapter with Fallbacks."""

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
        attempts = 0

        # Try primary model
        for _ in range(max_retries + 1):
            attempts += 1
            res = (
                mock_server_fn(model, attempts)
                if mock_server_fn
                else {"success": True, "reply": f"Echo from {model}: {prompt}"}
            )
            if res.get("success") and res.get("reply"):
                return {"reply": res["reply"], "modelUsed": model, "attempts": attempts}

        # Fallback model
        if fallback_model:
            attempts += 1
            fallback_res = (
                mock_server_fn(fallback_model, attempts)
                if mock_server_fn
                else {"success": True, "reply": f"Fallback from {fallback_model}: {prompt}"}
            )
            if fallback_res.get("success") and fallback_res.get("reply"):
                return {
                    "reply": fallback_res["reply"],
                    "modelUsed": fallback_model,
                    "attempts": attempts,
                }

        raise RuntimeError(f"All attempts failed for model {model}")
