from collections.abc import Callable
from typing import TypedDict


class Reply(TypedDict):
    text: str
    eval_count: int
    eval_duration_ns: float


# Ask one model tag one prompt. Against Ollama this is POST /api/chat; offline it is a fake.
Chat = Callable[[str, str], Reply]


class Case(TypedDict):
    prompt: str
    expect: str


class Row(TypedDict):
    tag: str
    accuracy: float
    tokens_per_second: float


def benchmark(tags: list[str], cases: list[Case], chat: Chat) -> list[Row]:
    """Compare several quantisations of one model (the tags) on the same prompts.

    - Validate before any call: `tags` is nonempty, every tag is a nonblank str, no tag repeats;
      `cases` is nonempty and every prompt and expect is a nonblank str. Otherwise raise ValueError.
    - Go through the tags in the order given and, for each tag, the cases in the order given, one call at
      a time. Call `chat(tag, prompt)`.
    - A reply is correct when its text, lower-cased, contains `expect` after trimming and lower-casing it.
    - Per tag, return `accuracy` = correct replies / number of cases (0 to 1) and
      `tokens_per_second` = total eval_count / (total eval_duration_ns / 1e9) over that tag's replies.
    - A reply whose eval_count is not an int of 0 or more (a bool is not a count), or whose
      eval_duration_ns is not a positive finite number, raises ValueError whose message contains the tag.
    - An error from `chat` propagates unchanged and no later call is made.
    - Return one row per tag, in the order given.
    """
    raise NotImplementedError("Implement exercise 09.3 benchmark")
