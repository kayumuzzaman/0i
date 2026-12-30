"""Chapter 35: configuration and secrets for an LLM service, checked at start-up.

Three things a deployed LLM app needs from its configuration:

1. Every setting is read from the environment and checked before the
   service takes traffic. All problems are reported at once, and the
   process refuses to start rather than fail on the first request.
2. The secret (the provider key) is read, used and never printed. Log
   lines pass through a redactor that masks the key's value and anything
   shaped like a provider key.
3. The settings that change what the model does (model id, prompt
   version, max tokens, temperature) are hashed into a release id, so a
   log line, an eval run and a dashboard can all say which release they
   saw. The secret is not part of the hash.

The environments below are EXAMPLE data written for the book; the key
values are fake. The TypeScript twin, config_check.ts, prints the same.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass

PROVIDERS = ("anthropic", "openai", "ollama")
# A moving alias can change under a running service. Refuse these.
ALIAS_PATTERN = re.compile(r"(-latest|:latest)$")
KEY_SHAPE = re.compile(r"\b(sk-[A-Za-z0-9_-]{8,})")


@dataclass(frozen=True)
class ServiceConfig:
    provider: str
    model_id: str
    prompt_version: str
    temperature: float | None  # None: not sent, because many current models refuse it
    max_tokens: int
    timeout_ms: int
    api_key: str  # the secret: used, never printed

    def release_settings(self) -> dict[str, object]:
        """What decides the model's behaviour. Not the key, not the timeout.
        A service with tools or retrieval adds a version of each here."""
        return {
            "max_tokens": self.max_tokens,
            "model_id": self.model_id,
            "prompt_version": self.prompt_version,
            "provider": self.provider,
            "temperature": self.temperature,
        }

    def release_id(self) -> str:
        text = json.dumps(self.release_settings(), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def _number(env: dict[str, str], name: str, problems: list[str]) -> float | None:
    raw = env.get(name)
    if raw is None or raw.strip() == "":
        problems.append(f"{name} is missing")
        return None
    try:
        return float(raw)
    except ValueError:
        problems.append(f"{name} is not a number: {raw!r}")
        return None


def load_config(env: dict[str, str]) -> tuple[ServiceConfig | None, list[str]]:
    """Return the config, or None and every problem found."""
    problems: list[str] = []
    provider = env.get("LLM_PROVIDER", "")
    if provider not in PROVIDERS:
        problems.append(f"LLM_PROVIDER must be one of {', '.join(PROVIDERS)}, not {provider!r}")
    model_id = env.get("LLM_MODEL_ID", "")
    if model_id == "":
        problems.append("LLM_MODEL_ID is missing")
    elif ALIAS_PATTERN.search(model_id):
        problems.append(f"LLM_MODEL_ID {model_id!r} is a moving alias; pin a model id")
    prompt_version = env.get("PROMPT_VERSION", "")
    if not re.fullmatch(r"v\d+\.\d+\.\d+", prompt_version):
        problems.append(f"PROMPT_VERSION must look like v1.2.3, not {prompt_version!r}")
    # Optional: leave it out for a model that refuses the setting (Chapter 5).
    temperature = _number(env, "LLM_TEMPERATURE", problems) if env.get("LLM_TEMPERATURE") else None
    if temperature is not None and not 0.0 <= temperature <= 1.0:
        problems.append(f"LLM_TEMPERATURE must be between 0 and 1, not {temperature}")
    max_tokens = _number(env, "LLM_MAX_TOKENS", problems)
    if max_tokens is not None and (max_tokens != int(max_tokens) or not 1 <= max_tokens <= 8192):
        problems.append(f"LLM_MAX_TOKENS must be a whole number from 1 to 8192, not {max_tokens:g}")
    timeout = _number(env, "LLM_TIMEOUT_MS", problems)
    if timeout is not None and not 1000 <= timeout <= 120000:
        problems.append(f"LLM_TIMEOUT_MS must be from 1000 to 120000, not {timeout:g}")
    api_key = env.get("LLM_API_KEY", "")
    if provider in ("anthropic", "openai") and api_key == "":
        problems.append("LLM_API_KEY is missing (needed for a hosted provider)")
    if problems:
        return None, problems
    assert max_tokens is not None and timeout is not None
    return (
        ServiceConfig(
            provider=provider,
            model_id=model_id,
            prompt_version=prompt_version,
            temperature=temperature,
            max_tokens=int(max_tokens),
            timeout_ms=int(timeout),
            api_key=api_key,
        ),
        [],
    )


def redact(line: str, secrets: list[str]) -> str:
    """Mask known secret values, then anything shaped like a provider key."""
    for secret in secrets:
        if secret:
            line = line.replace(secret, "[REDACTED]")
    return KEY_SHAPE.sub("[REDACTED]", line)


def main() -> None:
    good = {
        "LLM_PROVIDER": "anthropic",
        "LLM_MODEL_ID": "claude-sonnet-5-5",
        "PROMPT_VERSION": "v3.2.0",
        "LLM_MAX_TOKENS": "1024",
        "LLM_TIMEOUT_MS": "30000",
        "LLM_API_KEY": "sk-ant-EXAMPLE0000fakekey",
    }
    print("== 1. a good environment")
    config, problems = load_config(good)
    assert config is not None and not problems
    print(f"provider={config.provider} model={config.model_id} prompt={config.prompt_version}")
    print(f"release id: {config.release_id()}")

    print("== 2. the same release with a new key and a longer timeout")
    rotated, _ = load_config({**good, "LLM_API_KEY": "sk-ant-EXAMPLE1111rotated", "LLM_TIMEOUT_MS": "45000"})
    assert rotated is not None
    same = "same" if rotated.release_id() == config.release_id() else "different"
    print(f"release id: {rotated.release_id()} ({same} release)")

    print("== 3. a new prompt version is a new release")
    bumped, _ = load_config({**good, "PROMPT_VERSION": "v3.3.0"})
    assert bumped is not None
    print(f"release id: {bumped.release_id()}")

    print("== 4. a broken environment: every problem, then refuse to start")
    broken = {
        "LLM_PROVIDER": "anthropic",
        "LLM_MODEL_ID": "claude-sonnet-latest",
        "PROMPT_VERSION": "3.2",
        "LLM_MAX_TOKENS": "1024.5",
        "LLM_TIMEOUT_MS": "300",
    }
    none, problems = load_config(broken)
    assert none is None
    for problem in problems:
        print(f"  - {problem}")
    print(f"start-up refused: {len(problems)} problems")

    print("== 5. log lines pass through the redactor")
    lines = [
        f"calling {config.provider} with key {config.api_key}",
        "upstream echoed: invalid x-api-key sk-proj-EXAMPLE9999leaked",
        f"release {config.release_id()} answered in 812 ms",
    ]
    for line in lines:
        print(f"  {redact(line, [config.api_key])}")


if __name__ == "__main__":
    main()
