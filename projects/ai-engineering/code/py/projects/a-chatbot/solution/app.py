"""Project A reference solution: the HTTP API (FastAPI). The TypeScript track serves the
same endpoints with the same status codes and the same events, so the one web page in
code/shared/a-chatbot-web works with either backend.

  GET  /api/providers          the providers, the current choice, local-only mode
  POST /api/providers/select   {provider?, model?, localOnly?} -> the same view
  GET  /api/history            {messages}
  POST /api/history            {messages} replaces the conversation -> {messages}
  POST /api/chat               {message, thinkHarder?} -> text/event-stream:
                               start, delta..., then done or error
  GET  /                       the web page

Every error is {"error": ...}. The server is for this machine only:
- every POST must send content-type application/json. A page on another site cannot send
  that without a CORS preflight, which this server never answers, so it cannot spend your
  keys through your browser;
- with allowed_hosts (server.py passes 127.0.0.1 and localhost on its port), any other
  Host is refused, so a hostile domain that resolves to 127.0.0.1 (DNS rebinding) cannot
  read the API either;
- request bodies are capped at MAX_BODY_BYTES.
Bodies are read by hand rather than with Pydantic models so that errors have the same
shape and status codes as the Hono backend.
"""

# No `from __future__ import annotations` here: FastAPI reads these annotations at
# runtime, and Depends(start_chat) names a function local to create_app.
import json
from collections.abc import Awaitable, Callable, Iterable, Iterator
from pathlib import Path
from typing import Annotated, Any, cast

from chatbot import ChatEvent, ChatService, RequestError
from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.sse import EventSourceResponse, ServerSentEvent
from fastapi.staticfiles import StaticFiles

WEB_ROOT = Path(__file__).resolve().parents[4] / "shared" / "a-chatbot-web"

# 8 MiB: room for the largest history the page can send back (MAX_TURNS turns of
# MAX_MESSAGE characters, at most 4 bytes each in UTF-8: 6.4 MB) plus the JSON around it.
MAX_BODY_BYTES = 8 * 1024 * 1024

ROUTES: dict[str, list[str]] = {
    "/api/providers": ["GET"],
    "/api/providers/select": ["POST"],
    "/api/history": ["GET", "POST"],
    "/api/chat": ["POST"],
}
TOO_LARGE = f"the body is larger than {MAX_BODY_BYTES} bytes"


async def read_json(request: Request) -> dict[str, Any]:
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise RequestError(413, TOO_LARGE)
    raw = bytearray()
    async for chunk in request.stream():  # a chunked body has no Content-Length to trust
        raw += chunk
        if len(raw) > MAX_BODY_BYTES:
            raise RequestError(413, TOO_LARGE)
    if not request.headers.get("content-type", "").lower().startswith("application/json"):
        raise RequestError(415, "send content-type: application/json")
    try:
        body: Any = json.loads(raw)
    except ValueError as error:
        raise RequestError(400, "the body is not valid JSON") from error
    if not isinstance(body, dict):
        raise RequestError(400, "the body must be a JSON object")
    return cast(dict[str, Any], body)


Body = Annotated[dict[str, Any], Depends(read_json)]


def create_app(
    service: ChatService, web_root: Path = WEB_ROOT, allowed_hosts: list[str] | None = None
) -> FastAPI:
    """allowed_hosts: Host header values to serve, such as "127.0.0.1:8787"; None, any."""
    app = FastAPI(title="Project A chatbot", docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(RequestError)
    async def request_error(_: Request, error: RequestError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": error.message}, status_code=error.status)

    @app.exception_handler(Exception)
    async def unexpected(_: Request, error: Exception) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        # The detail stays in the server's log; the client gets a generic message.
        return JSONResponse({"error": "internal server error"}, status_code=500)

    @app.middleware("http")
    async def only_this_machine(  # pyright: ignore[reportUnusedFunction]
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if allowed_hosts is not None and request.headers.get("host") not in allowed_hosts:
            return JSONResponse({"error": "this server only answers to 127.0.0.1 and localhost"}, status_code=403)
        return await call_next(request)

    @app.get("/api/providers")
    def providers() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return service.providers()

    @app.post("/api/providers/select")
    def select(body: Body) -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return service.select(body)

    @app.get("/api/history")
    def get_history() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return {"messages": service.history()}

    @app.post("/api/history")
    def post_history(body: Body) -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return {"messages": service.replace_history(body.get("messages"))}

    # region chat-route
    def start_chat(body: Body) -> Iterator[ChatEvent]:
        # A dependency runs before the response starts, so a bad request is a plain 400.
        return service.chat(body.get("message"), body.get("thinkHarder", False))

    @app.post("/api/chat", response_class=EventSourceResponse)
    def chat(  # pyright: ignore[reportUnusedFunction]
        events: Annotated[Iterator[ChatEvent], Depends(start_chat)],
    ) -> Iterable[ServerSentEvent]:
        # A sync generator: FastAPI runs it in a worker thread and sends each event as it
        # comes. If the browser leaves, FastAPI stops asking for more.
        for e in events:
            yield ServerSentEvent(event=e["event"], data=e["data"])
    # endregion chat-route

    # Any other /api request: 405 for a known path with the wrong method, else 404.
    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
    def other(request: Request) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        allowed = ROUTES.get(request.url.path)
        if allowed:
            return JSONResponse({"error": f"use {' or '.join(allowed)}"}, status_code=405)
        return JSONResponse({"error": "not found"}, status_code=404)

    app.mount("/", StaticFiles(directory=web_root, html=True), name="web")
    return app
