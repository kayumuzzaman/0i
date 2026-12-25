"""Exercise 32.1 Solution: Spotlighting Context Sanitizer."""

from __future__ import annotations


def spotlight_context(raw_input: str) -> str:
    # Every < and >: a search for the exact tag misses "</untrusted_content >".
    escaped = raw_input.replace("<", "&lt;").replace(">", "&gt;")
    return f"<untrusted_content>\n{escaped}\n</untrusted_content>"


def validate_context_fence(fenced: str) -> bool:
    if not fenced.startswith("<untrusted_content>\n") or not fenced.endswith(
        "\n</untrusted_content>"
    ):
        return False
    inner = fenced[len("<untrusted_content>\n") : -len("\n</untrusted_content>")]
    # Without a < or a > inside, no spelling of the closing tag can be there.
    return "<" not in inner and ">" not in inner
