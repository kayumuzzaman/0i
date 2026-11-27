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


def _count(value: Any, name: str) -> int:
    if type(value) is not int or not 0 <= value <= SAFE:
        raise ValueError(f"{name} must be a nonnegative integer")
    return value


def parse_model_card(raw: Any) -> ModelCard:
    if not isinstance(raw, dict):
        raise ValueError("model card must be a JSON object")  # noqa: TRY004 (the contract says ValueError)
    data: dict[str, Any] = raw  # pyright: ignore[reportUnknownVariableType]
    model_id = data.get("id")
    if not isinstance(model_id, str) or model_id.strip() == "":
        raise ValueError("id must be a nonblank string")
    task = data.get("pipeline_tag")
    if task is not None and not isinstance(task, str):
        raise ValueError("pipeline_tag must be a string")
    tags = data.get("tags", [])
    if not isinstance(tags, list) or not all(isinstance(t, str) for t in tags):  # pyright: ignore[reportUnknownVariableType]
        raise ValueError("tags must be a list of strings")
    card = data.get("cardData")
    licence: Any = card.get("license") if isinstance(card, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    return {
        "id": model_id,
        "task": task,
        "license": licence if isinstance(licence, str) else None,
        "tags": list(tags),  # pyright: ignore[reportUnknownArgumentType]
        "downloads": _count(data.get("downloads"), "downloads"),
        "likes": _count(data.get("likes"), "likes"),
    }


def fetch_model_card(model_id: str, get_json: GetJson) -> ModelCard:
    parts = model_id.split("/")
    if len(parts) != 2 or not all(PART.fullmatch(p) for p in parts):
        raise ValueError("model id must look like owner/name")
    return parse_model_card(get_json(f"https://huggingface.co/api/models/{model_id}"))
