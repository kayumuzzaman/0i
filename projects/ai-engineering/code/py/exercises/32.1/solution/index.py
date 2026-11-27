"""Exercise 32.1 Solution: Spotlighting Context Sanitizer."""

from __future__ import annotations

import re


def spotlight_context(raw_input: str) -> str:
    escaped = re.sub(
        r"</untrusted_content>", "[ESCAPED_CLOSE]", raw_input, flags=re.IGNORECASE
    )
    escaped = re.sub(
        r"<untrusted_content>", "[ESCAPED_OPEN]", escaped, flags=re.IGNORECASE
    )
    return f"<untrusted_content>\n{escaped}\n</untrusted_content>"


def validate_context_fence(fenced: str) -> bool:
    if not fenced.startswith("<untrusted_content>\n") or not fenced.endswith(
        "\n</untrusted_content>"
    ):
        return False
    inner = fenced[len("<untrusted_content>\n") : -len("\n</untrusted_content>")]
    return not bool(re.search(r"</untrusted_content>", inner, flags=re.IGNORECASE))
