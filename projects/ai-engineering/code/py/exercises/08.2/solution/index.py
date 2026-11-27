from collections.abc import Callable
from typing import Any, Literal, TypedDict, cast

Provider = Literal["anthropic", "openai", "gemini"]


class ReasoningView(TypedDict):
    summaries: list[str]  # readable summary texts, trimmed, in response order
    reasoning_tokens: int  # billed reasoning tokens the response reports, or 0
    hidden: bool  # reasoning was billed but no summary text came back


def _summary_texts(entries: Any, kind: str) -> list[Any]:
    if not isinstance(entries, list):
        return []
    return [
        cast(dict[str, Any], s).get("text")
        for s in cast(list[Any], entries)
        if isinstance(s, dict) and cast(dict[str, Any], s).get("type") == kind
    ]


def _details(usage: dict[str, Any], key: str) -> Any:
    details: object = usage.get("output_tokens_details")
    return cast(dict[str, Any], details).get(key) if isinstance(details, dict) else None


# Where each provider keeps its list, how to read the reasoning texts from one
# entry, and where the billed reasoning-token count lives.
Shape = tuple[
    str, Callable[[dict[str, Any]], list[Any]], Callable[[dict[str, Any]], Any]
]
SHAPES: dict[str, Shape] = {
    "anthropic": (
        "content",
        lambda b: [b.get("thinking")] if b.get("type") == "thinking" else [],
        lambda u: _details(u, "thinking_tokens"),
    ),
    "openai": (
        "output",
        lambda i: (
            _summary_texts(i.get("summary"), "summary_text")
            if i.get("type") == "reasoning"
            else []
        ),
        lambda u: _details(u, "reasoning_tokens"),
    ),
    "gemini": (
        "steps",
        lambda s: (
            _summary_texts(s.get("summary"), "text")
            if s.get("type") == "thought"
            else []
        ),
        lambda u: u.get("total_thought_tokens"),
    ),
}


def view_reasoning(provider: str, response: Any) -> ReasoningView:
    """A reasoning summary viewer for three response shapes (trimmed to
    the fields used here):

    anthropic (Messages): `content` is a list of blocks. A block with
      type "thinking" carries its summary in `thinking` (an empty string when
      display is "omitted"). Tokens: usage.output_tokens_details.thinking_tokens.
    openai (Responses): `output` is a list of items. An item with type
      "reasoning" has a `summary` list; each element with type "summary_text"
      carries `text`. Tokens: usage.output_tokens_details.reasoning_tokens.
    gemini (Interactions): `steps` is a list. A step with type "thought" has an
      optional `summary` list; each element with type "text" carries `text`.
      Tokens: usage.total_thought_tokens.

    Collect every nonblank summary text, stripped, in order; skip blank ones and
    any other block, item or step type. A missing usage or token field counts
    as 0. `hidden` is True exactly when there are no summaries but
    reasoning_tokens is above 0.

    Raise ValueError (the wording is yours) for an unknown provider, or when the
    response is not a dict whose list field (`content`, `output` or `steps`)
    is a list.
    """
    if provider not in SHAPES:
        raise ValueError(f"unknown provider {provider!r}")
    list_key, texts, tokens = SHAPES[provider]
    body = cast(dict[str, Any], response) if isinstance(response, dict) else None
    entries: object = body.get(list_key) if body is not None else None
    if not isinstance(entries, list):
        raise ValueError(f"a {provider} response needs a {list_key} list")  # noqa: TRY004
    summaries = [
        text.strip()
        for entry in cast(list[Any], entries)
        if isinstance(entry, dict)
        for text in texts(cast(dict[str, Any], entry))
        if isinstance(text, str) and text.strip()
    ]
    usage: object = cast(dict[str, Any], body).get("usage")
    counted = tokens(cast(dict[str, Any], usage)) if isinstance(usage, dict) else None
    reasoning_tokens = (
        counted if isinstance(counted, int) and not isinstance(counted, bool) else 0
    )
    return {
        "summaries": summaries,
        "reasoning_tokens": reasoning_tokens,
        "hidden": not summaries and reasoning_tokens > 0,
    }


def format_reasoning(view: ReasoningView) -> str:
    """Format a view for a user, exactly as follows (N is reasoning_tokens):

    - no summaries and N is 0:  "No reasoning on this turn."
    - hidden:                   "Reasoning hidden (N tokens billed)."
    - otherwise: the line "Reasoning summary (N tokens billed):" followed by one
      line per summary, "- " plus the summary with each run of whitespace
      (including newlines) collapsed to one space. Lines join with "\\n".
    N is written with no thousands separator.
    """
    n = view["reasoning_tokens"]
    if not view["summaries"]:
        return (
            "No reasoning on this turn."
            if n == 0
            else f"Reasoning hidden ({n} tokens billed)."
        )
    lines = [f"- {' '.join(s.split())}" for s in view["summaries"]]
    return "\n".join([f"Reasoning summary ({n} tokens billed):", *lines])
