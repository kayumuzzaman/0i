"""The shared prompt layer, Python side.

Import it from a lab, an exercise or a project like this:

    from shared.prompts import buildPrompt, PromptRegistry

``code/ts/shared/prompts/index.ts`` is the TypeScript twin; the two agree name
for name and value for value.
"""

from shared.prompts.builder import (
    SECTION_ORDER,
    BuildOptions,
    BuiltPrompt,
    PromptExample,
    PromptParts,
    PromptSection,
    build_prompt,
    buildPrompt,
    canonical_text,
    canonicalText,
    estimate_tokens,
    estimateTokens,
    prompt_hash,
    promptHash,
    utf8_byte_length,
    utf8ByteLength,
)
from shared.prompts.registry import PromptRegistry, PromptVersion

__all__ = [
    "SECTION_ORDER",
    "BuildOptions",
    "BuiltPrompt",
    "PromptExample",
    "PromptParts",
    "PromptRegistry",
    "PromptSection",
    "PromptVersion",
    "buildPrompt",
    "build_prompt",
    "canonicalText",
    "canonical_text",
    "estimateTokens",
    "estimate_tokens",
    "promptHash",
    "prompt_hash",
    "utf8ByteLength",
    "utf8_byte_length",
]
