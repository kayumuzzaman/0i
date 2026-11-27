"""The shared prompt builder: the one place in the book that turns a prompt's
parts into text, counts its tokens and prices it.

Chapter 10's lab, Chapter 11's context packer and Project B's triage service all
build their prompts here, so they all order their sections the same way and all
quote the same token count.

The TypeScript twin lives in ``code/ts/shared/prompts/builder.ts``. The two agree
name for name, argument for argument, and value for value.

Everything here is pure: no clock, no I/O, no network, no dependencies.

The names are the ones the plan names, in the plan's spelling, so that the two
languages read the same at the call site: ``buildPrompt``, ``estimateTokens``,
``promptHash``. The PEP 8 spellings are exported as aliases.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any, TypedDict, cast


class PromptExample(TypedDict, total=False):
    """One worked example inside a prompt."""

    input: str
    output: str
    note: str


class PromptParts(TypedDict, total=False):
    """The parts of a prompt. Every part is optional.

    A part that is absent or empty contributes no section.
    """

    role: str
    task: str
    context: str
    examples: list[PromptExample]
    constraints: list[str]
    outputFormat: str


class PromptSection(TypedDict):
    """One section of a built prompt."""

    name: str
    text: str
    heading: str
    tokens: int


class BuildOptions(TypedDict, total=False):
    """How to build the prompt."""

    pricePerMillionTokens: float
    separator: str
    headingStyle: str


class BuiltPrompt(TypedDict):
    """A built prompt, with its sections and its price."""

    text: str
    sections: list[PromptSection]
    tokens: int
    estimatedCost: float


#: The section names, in the order ``buildPrompt`` puts them in.
SECTION_ORDER = (
    "ROLE",
    "TASK",
    "CONTEXT",
    "EXAMPLES",
    "CONSTRAINTS",
    "OUTPUT FORMAT",
)


def utf8ByteLength(text: str) -> int:
    """The number of UTF-8 bytes a string takes.

    A lone surrogate is counted as the three bytes of U+FFFD, which is what
    ``TextEncoder`` does in the browser and what the TypeScript twin does, so the
    two languages agree even on text that is not valid Unicode.
    """
    return len(_utf8_bytes(text))


def _utf8_bytes(text: str) -> bytes:
    """The UTF-8 bytes of a string, with lone surrogates written as U+FFFD.

    Python's own encoder refuses a lone surrogate and ``errors="replace"`` would
    write a one-byte ``?`` instead. The browser's ``TextEncoder`` writes U+FFFD,
    so that is what this writes too.
    """
    if all(not 0xD800 <= ord(character) <= 0xDFFF for character in text):
        return text.encode("utf-8")
    return "".join(
        "�" if 0xD800 <= ord(character) <= 0xDFFF else character for character in text
    ).encode("utf-8")


def estimateTokens(text: str) -> int:
    """An estimate of how many tokens a text is worth.

    **This is an approximation, not a provider's tokenizer.** A byte-level BPE
    (Chapter 4's teaching tokenizer is one) merges common byte pairs, so a real
    count depends on the model's vocabulary. This function uses the rule that is
    easy to state, easy to check on paper and identical in TypeScript and Python:

    > ``tokens = ceil(utf8 bytes / 4)``, and 0 for an empty string.

    For English prose that lands close to the usual "about four characters per
    token" rule of thumb. For text in a script that uses three bytes per
    character it over-counts, because a real tokenizer charges roughly one token
    per character there.

    The number is deterministic: the same text always gives the same count, with
    no network, no model and no API key.
    """
    if not text:
        return 0
    return math.ceil(utf8ByteLength(text) / 4)


def _canonical_example(example: Mapping[str, Any]) -> str:
    fields = cast("dict[str, Any]", example)
    if not isinstance(fields.get("input"), str) or not isinstance(
        fields.get("output"), str
    ):
        raise TypeError("expected { input, output } examples")
    note = fields.get("note")
    note_text = f" ({note.strip()})" if isinstance(note, str) and note.strip() else ""
    return f"{fields['input']} -> {fields['output']}{note_text}"


def _check_parts(parts: object) -> Mapping[str, Any]:
    """Check that ``parts`` is a mapping of prompt parts, and return it.

    The public functions take ``object`` on purpose: they validate the caller's
    data at runtime, so the check below is real work, not a type assertion.
    """
    if not isinstance(parts, Mapping):
        raise TypeError("expected a PromptParts object")
    return cast("Mapping[str, Any]", parts)


def canonicalText(parts: object) -> str:
    """The canonical text of a prompt: its parts, in a fixed order.

    The examples are rendered one per line as ``input -> output``. The canonical
    text does not depend on the separator or the heading style, so the same
    parts always hash the same.
    """
    parts = _check_parts(parts)
    lines: list[str] = []

    def push(name: str, value: Any) -> None:
        if value is None:
            return
        if not isinstance(value, str):
            raise TypeError(f"{name.lower()} must be a string")
        trimmed = value.strip()
        if not trimmed:
            return
        lines.append(f"{name}\n{trimmed}")

    push("ROLE", parts.get("role"))
    push("TASK", parts.get("task"))
    push("CONTEXT", parts.get("context"))
    examples = parts.get("examples")
    if examples is not None:
        if not isinstance(examples, (list, tuple)):
            raise TypeError("examples must be an array")
        rendered = [
            _canonical_example(cast("Mapping[str, Any]", example))
            for example in cast("list[Any]", examples)
        ]
        if rendered:
            lines.append("EXAMPLES\n" + "\n".join(rendered))
    constraints = parts.get("constraints")
    if constraints is not None:
        if not isinstance(constraints, (list, tuple)):
            raise TypeError("constraints must be an array")
        kept: list[str] = []
        for constraint in cast("list[Any]", constraints):
            if not isinstance(constraint, str):
                raise TypeError("expected string constraints")
            trimmed = constraint.strip()
            if trimmed:
                kept.append(f"- {trimmed}")
        if kept:
            lines.append("CONSTRAINTS\n" + "\n".join(kept))
    push("OUTPUT FORMAT", parts.get("outputFormat"))
    return "\n".join(lines)


def promptHash(parts: object) -> str:
    """The content hash of a prompt: a 64-bit FNV-1a digest of its canonical text.

    This is a **non-cryptographic** hash. It is there so that a prompt's history
    can be inspected and two versions compared cheaply; it is not a security
    measure. (Chapter 6's ``hashlib`` and Node's ``node:crypto`` hold SHA-256 if
    a security-grade digest is wanted.)

    The result is sixteen lowercase hex characters, the same as the TypeScript
    twin's, for the same parts.
    """
    text = canonicalText(parts)
    data = _utf8_bytes(text)
    # FNV-1a, 64-bit.
    hash_value = 0xCBF29CE484222325
    prime = 0x100000001B3
    mask = 0xFFFFFFFFFFFFFFFF
    for byte in data:
        hash_value = (hash_value ^ byte) & mask
        hash_value = (hash_value * prime) & mask
    return f"{hash_value:016x}"


def _heading_for(name: str, style: str) -> str:
    return name if style == "plain" else f"## {name}"


def _trimmed_or_none(value: Any, name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise TypeError(f"{name} must be a string")
    trimmed = value.strip()
    return trimmed or None


def buildPrompt(parts: object, options: Mapping[str, Any] | None = None) -> BuiltPrompt:
    """Build a prompt from its parts.

    The sections always come out in this order: ``ROLE``, ``TASK``, ``CONTEXT``,
    ``EXAMPLES``, ``CONSTRAINTS``, ``OUTPUT FORMAT``. A part that is missing,
    empty or only whitespace contributes no section, so the prompt never carries
    an empty heading.

    ``tokens`` is ``estimateTokens(text)`` for the whole prompt. Each section also
    carries its own token count; those do not add up to the total, because the
    blank lines between the sections are counted once, in the total.

    ``estimatedCost`` is ``tokens / 1e6 * pricePerMillionTokens``. With no price
    given it is 0.
    """
    parts = _check_parts(parts)
    options = options or {}
    separator = options.get("separator", "\n\n")
    if not isinstance(separator, str):
        raise TypeError("separator must be a string")
    style = options.get("headingStyle", "markdown")
    if style not in ("markdown", "plain"):
        raise TypeError("headingStyle must be 'markdown' or 'plain'")
    price = options.get("pricePerMillionTokens", 0)
    if (
        not isinstance(price, (int, float))
        or isinstance(price, bool)
        or not math.isfinite(price)
        or price < 0
    ):
        # The TypeScript twin raises a RangeError here; Python's name for the
        # same thing is a ValueError, the way Appendix E does it too.
        raise ValueError("pricePerMillionTokens must be a nonnegative number")

    sections: list[PromptSection] = []

    def add(name: str, text: str) -> None:
        heading = _heading_for(name, style)
        sections.append(
            {
                "name": name,
                "text": text,
                "heading": heading,
                "tokens": estimateTokens(text),
            }
        )

    role = _trimmed_or_none(parts.get("role"), "role")
    if role is not None:
        add("ROLE", role)
    task = _trimmed_or_none(parts.get("task"), "task")
    if task is not None:
        add("TASK", task)
    context = _trimmed_or_none(parts.get("context"), "context")
    if context is not None:
        add("CONTEXT", context)

    examples = parts.get("examples")
    if examples is not None:
        if not isinstance(examples, (list, tuple)):
            raise TypeError("examples must be an array")
        lines: list[str] = []
        for example in cast("list[Any]", examples):
            if not isinstance(example, dict):
                raise TypeError("expected { input, output } examples")
            fields = cast("dict[str, Any]", example)
            if not isinstance(fields.get("input"), str) or not isinstance(
                fields.get("output"), str
            ):
                raise TypeError("expected { input, output } examples")
            note = fields.get("note")
            note_text = (
                f" ({note.strip()})" if isinstance(note, str) and note.strip() else ""
            )
            lines.append(
                f"Input: {fields['input']}\nOutput: {fields['output']}{note_text}"
            )
        if lines:
            add("EXAMPLES", "\n\n".join(lines))

    constraints = parts.get("constraints")
    if constraints is not None:
        if not isinstance(constraints, (list, tuple)):
            raise TypeError("constraints must be an array")
        constraint_lines: list[str] = []
        for constraint in cast("list[Any]", constraints):
            if not isinstance(constraint, str):
                raise TypeError("expected string constraints")
            trimmed = constraint.strip()
            if trimmed:
                constraint_lines.append(f"- {trimmed}")
        if constraint_lines:
            add("CONSTRAINTS", "\n".join(constraint_lines))

    output_format = _trimmed_or_none(parts.get("outputFormat"), "outputFormat")
    if output_format is not None:
        add("OUTPUT FORMAT", output_format)

    text = separator.join(
        f"{section['heading']}\n{section['text']}" for section in sections
    )
    tokens = estimateTokens(text)

    return {
        "text": text,
        "sections": sections,
        "tokens": tokens,
        "estimatedCost": (tokens / 1_000_000) * price,
    }


# PEP 8 spellings, for readers who expect them. The plan's spellings above are
# the canonical names; these are the same functions under their snake_case names.
utf8_byte_length = utf8ByteLength
estimate_tokens = estimateTokens
canonical_text = canonicalText
prompt_hash = promptHash
build_prompt = buildPrompt
