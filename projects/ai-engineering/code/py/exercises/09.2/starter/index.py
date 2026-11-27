import re
from collections.abc import Callable
from typing import Any, TypedDict

SAFE = 2**53 - 1
PART = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


class ModelCard(TypedDict):
    id: str
    task: str | None
    license: str | None
    tags: list[str]
    downloads: int
    likes: int


GetJson = Callable[[str], Any]


def parse_model_card(raw: Any) -> ModelCard:
    """Turn the JSON the Hugging Face Hub returns for one model into a ModelCard. Treat it as untrusted.

    - `raw` must be a dict: else raise ValueError.
    - `id` must be a nonblank str: else raise.
    - `pipeline_tag` is the task: a str, or absent (task None). Any other type: raise.
    - `tags` is a list of str, or absent (an empty list). Anything else: raise. Return a copy.
    - `downloads` and `likes` must each be an int from 0 to 2**53 - 1 (a bool is not a count): else raise.
    - `cardData` is optional; when it is a dict with a str `license`, that is the licence,
      otherwise the licence is None.
    """
    _ = raw
    raise NotImplementedError("Implement exercise 09.2 parse_model_card")


def fetch_model_card(model_id: str, get_json: GetJson) -> ModelCard:
    """Fetch and parse the card for `model_id` ("owner/name").

    - Each of the two parts must fully match [A-Za-z0-9][A-Za-z0-9._-]* and there must be exactly one
      slash; otherwise raise ValueError BEFORE calling `get_json`. (A trailing newline is not allowed.)
    - Call `get_json` once, with exactly f"https://huggingface.co/api/models/{model_id}", and parse the result.
    - An error from `get_json` propagates unchanged.
    """
    _ = (model_id, get_json, PART, SAFE)
    raise NotImplementedError("Implement exercise 09.2 fetch_model_card")
