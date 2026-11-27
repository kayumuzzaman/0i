"""One effort setting, three request shapes.

These fragments are merged into a full request body; no request is sent. Field
names were checked against each provider's documentation (see the chapter's
Sources).
"""

import json
from typing import Literal

Effort = Literal["none", "low", "medium", "high"]
Provider = Literal["anthropic", "openai", "gemini"]


# region map
def reasoning_fields(provider: Provider, effort: Effort) -> dict[str, object]:
    match provider:
        case "anthropic":
            # Effort sits in output_config; switching thinking off is a thinking setting.
            if effort == "none":
                # There is no Anthropic body that turns thinking off on every model.
                # Claude Opus 5.5 rejects {type: "disabled"} with HTTP 400, and
                # Sonnet 5.5 rejects it too; Haiku 5.5 accepts it at high effort or
                # below, and Sonnet 5.5 accepts {type: "between_tools"} there. So the
                # "off" body depends on the model, and this helper does not know which
                # model will receive the request. It refuses instead of guessing.
                return {
                    "refusal": (
                        'refused: no model-independent "off" body; Opus 5.5 rejects '
                        '{"type":"disabled"} (HTTP 400). Pick the model first, then send '
                        '{"type":"disabled"} on Haiku 5.5 (high effort or below) or '
                        '{"type":"between_tools"} on Sonnet 5.5 (high effort or below).'
                    )
                }
            return {"body": {"output_config": {"effort": effort}}}
        case "openai":
            return {"body": {"reasoning": {"effort": effort}}}
        case "gemini":
            # Gemini has no "none" level; "minimal" is its near-off setting.
            level = "minimal" if effort == "none" else effort
            return {"body": {"generation_config": {"thinking_level": level}}}


# endregion map


providers: list[Provider] = ["anthropic", "openai", "gemini"]
efforts: list[Effort] = ["none", "low", "high"]
for effort in efforts:
    print(f"effort={effort}")
    for provider in providers:
        fields = reasoning_fields(provider, effort)
        if "refusal" in fields:
            print(f"  {provider:<10} {fields['refusal']}")
            continue
        body = json.dumps(fields["body"], separators=(",", ":"))
        print(f"  {provider:<10} {body}")
