from collections.abc import Callable
from typing import Any

Post = Callable[[dict[str, Any]], Any]


class Conversation:
    """A chat that keeps its history on OpenAI's servers with the Responses API.

    `post(body)` sends one POST /v1/responses request and returns the parsed JSON
    response. The tests pass a fake, so no key or network is needed.

    Contract (the tests check exactly this):
    - `send(text)` raises ValueError for blank text, without calling `post`.
    - The body is {"model", "input": text, "store": True}, plus "instructions" when the
      conversation has them (top-level instructions do not carry over, so send them on
      every turn), plus "previous_response_id" once there is an earlier response.
    - A response whose "status" is not "completed" raises ValueError with that status in
      the message; a response without a string "id" raises ValueError. In both cases
      `response_id` keeps its previous value.
    - On success, `response_id` becomes the response's "id", and `send` returns the text
      of every "output_text" part inside "message" items, joined in order.
    - An exception from `post` propagates unchanged and is not retried.
    - `reset()` forgets the chain, so the next turn starts a new conversation.
    """

    def __init__(self, post: Post, model: str, instructions: str | None = None) -> None:
        self.post = post
        self.model = model
        self.instructions = instructions
        self.response_id: str | None = None

    def send(self, text: str) -> str:
        raise NotImplementedError("build the request, call post, read the reply")

    def reset(self) -> None:
        raise NotImplementedError
