"""Offline by default; LIVE=1 plus an explicit backend/model permits network."""

import json
import math
import os
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import TypedDict, cast
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener


class Completion(TypedDict):
    text: str
    reason: str


class Recording(TypedDict):
    provenance: str
    prompt: str
    groups: dict[str, list[Completion]]


recording = cast(
    Recording,
    json.loads(
        (
            Path(__file__).resolve().parents[4] / "assets/data/chapter05-recording.json"
        ).read_text()
    ),
)
PROMPT = recording["prompt"]
PROVENANCE = recording["provenance"]
# The local model for the live Ollama route, pinned in this one place (mirrored by the
# `ollama-lab-model` entry in data/facts.json). A small instruct model; the native
# generate API documents logprobs/top_logprobs. Override with OLLAMA_MODEL.
PINNED_OLLAMA_MODEL = "llama3.2:1b"
Transport = Callable[[str, dict[str, object], dict[str, str]], object]


def record(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise TypeError("invalid response object")
    return cast(dict[str, object], value)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        raise ValueError("redirect refused")


def post(url: str, body: dict[str, object], headers: dict[str, str]) -> object:
    request = Request(
        url,
        data=json.dumps(body).encode(),
        method="POST",
        headers={"Content-Type": "application/json", **headers},
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=60) as response:
            return cast(object, json.load(response))
    except HTTPError as exc:
        raise RuntimeError(
            f"HTTP {exc.code}; check model capability and credentials"
        ) from None
    except URLError:
        host = urlparse(url).netloc
        raise RuntimeError(
            f"cannot reach {host}; for Ollama, start it (ollama serve) "
            f"and pull {PINNED_OLLAMA_MODEL}"
        ) from None


def live_model(env: Mapping[str, str] | None = None) -> str:
    """The model a live run will actually use for its backend; raises on a bad setup."""
    env = os.environ if env is None else env
    if env.get("BACKEND") == "ollama":
        return env.get("OLLAMA_MODEL") or PINNED_OLLAMA_MODEL
    if env.get("BACKEND") == "openai":
        if not env.get("OPENAI_MODEL"):
            raise ValueError("set OPENAI_API_KEY and OPENAI_MODEL")
        return env["OPENAI_MODEL"]
    raise ValueError("LIVE=1 requires BACKEND=ollama or BACKEND=openai")


def complete(
    prompt: str,
    max_output: int,
    trial: int,
    temperature: float | None = None,
    env: Mapping[str, str] | None = None,
    transport: Transport = post,
) -> Completion:
    env = os.environ if env is None else env
    if (
        type(max_output) is not int
        or not 1 <= max_output <= 256
        or type(trial) is not int
        or not 0 <= trial <= 4
        or (
            temperature is not None
            and (not math.isfinite(temperature) or not 0 <= temperature <= 2)
        )
    ):
        raise ValueError("invalid request: output 1..256, trial 0..4, temperature 0..2")
    if env.get("LIVE") != "1":
        key = "default" if temperature is None else f"{temperature:g}"
        if prompt != PROMPT or key not in recording["groups"]:
            raise ValueError(
                "no recording for this prompt/temperature; the free alternative is the "
                f"local route: LIVE=1 BACKEND=ollama (model {PINNED_OLLAMA_MODEL}), "
                "or keep LIVE unset (or LIVE=0) and use the lab prompt"
            )
        return recording["groups"][key][trial].copy()
    if env.get("BACKEND") == "ollama":
        options: dict[str, object] = {"num_predict": max_output}
        if temperature is not None:
            options["temperature"] = temperature
        data = record(
            transport(
                "http://127.0.0.1:11434/api/generate",
                {
                    "model": live_model(env),
                    "prompt": prompt,
                    "stream": False,
                    "options": options,
                },
                {},
            )
        )
        if data.get("done") is not True or not isinstance(data.get("response"), str):
            raise ValueError("incomplete Ollama envelope")
        reason = data.get("done_reason")
        return {
            "text": cast(str, data["response"]),
            "reason": reason if isinstance(reason, str) else "unknown",
        }
    if env.get("BACKEND") == "openai":
        if not env.get("OPENAI_API_KEY") or not env.get("OPENAI_MODEL"):
            raise ValueError("set OPENAI_API_KEY and OPENAI_MODEL")
        if temperature is not None:
            raise ValueError("provider comparison uses defaults; omit temperature")
        data = record(
            transport(
                "https://api.openai.com/v1/chat/completions",
                {
                    "model": env["OPENAI_MODEL"],
                    "messages": [{"role": "user", "content": prompt}],
                    "max_completion_tokens": max_output,
                    "store": False,
                },
                {"Authorization": f"Bearer {env['OPENAI_API_KEY']}"},
            )
        )
        choices = data.get("choices")
        if not isinstance(choices, list) or len(cast(list[object], choices)) != 1:
            raise ValueError("missing choice")
        choice = record(cast(list[object], choices)[0])
        message = record(choice.get("message"))
        if isinstance(message.get("refusal"), str) and message["refusal"]:
            return {"text": "", "reason": "refusal"}
        text, reason = message.get("content"), choice.get("finish_reason")
        return {
            "text": text if isinstance(text, str) else "",
            "reason": reason if isinstance(reason, str) else "unknown",
        }
    raise ValueError("LIVE=1 requires BACKEND=ollama or BACKEND=openai")
