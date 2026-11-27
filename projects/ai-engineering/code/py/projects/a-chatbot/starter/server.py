"""Project A, given code: start the chatbot on http://127.0.0.1:8787/.

  uv run python projects/a-chatbot/starter/server.py      your code
  uv run python projects/a-chatbot/solution/server.py     the reference

Offline by default: every provider replays its EXAMPLE recording from Chapter 7, so no
key and no network are needed. LIVE=1 uses the network with keys from the environment
(each message is then a billable request), and LOCAL_ONLY=1 locks the app to providers on
this machine.
"""

from __future__ import annotations

import os
from collections.abc import Mapping

from app import MAX_BODY_BYTES, WEB_ROOT, create_app
from chatbot import MAX_MESSAGE, MAX_TURNS, ChatService, RequestError
from registry import (
    PROVIDERS,
    LiveConnections,
    ProviderEntry,
    RecordedConnections,
    is_local,
    local_only,
    parse_sse,
)

# The acceptance tests load this one module and reach everything through it.
__all__ = [
    "MAX_BODY_BYTES",
    "MAX_MESSAGE",
    "MAX_TURNS",
    "PROVIDERS",
    "WEB_ROOT",
    "ChatService",
    "ProviderEntry",
    "RecordedConnections",
    "RequestError",
    "create_app",
    "create_service",
    "is_local",
    "local_only",
    "parse_sse",
]

PORT = 8787


def create_service(env: Mapping[str, str] = os.environ) -> ChatService:
    connections = LiveConnections(env) if env.get("LIVE") == "1" else RecordedConnections()
    return ChatService(connections, lock_local_only=env.get("LOCAL_ONLY") == "1")


if __name__ == "__main__":
    import uvicorn

    service = create_service()
    view = service.providers()
    mode = "LIVE: real requests" if view["mode"] == "live" else "offline: EXAMPLE recordings"
    print(f"Project A on http://127.0.0.1:{PORT}/ ({mode}{', local only' if view['localOnly'] else ''})")
    # Loopback only: the API has no login, so it must not be reachable from the network.
    app = create_app(service, allowed_hosts=[f"127.0.0.1:{PORT}", f"localhost:{PORT}"])
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
