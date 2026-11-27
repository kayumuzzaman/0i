"""EXAMPLE: the anatomy of a prompt, built with the shared prompt builder.

The prompt below is written by hand for this book. It was not captured from a
live API and the labels are not a measurement of a real model.

Run it::

    uv run python examples/10/anatomy.py

The TypeScript twin is ``code/ts/examples/10/anatomy.ts``; the two print the
same lines, so the recording in ``anatomy.txt`` holds for both.
"""

from __future__ import annotations

import sys
from pathlib import Path

# code/py goes on the path so `shared.prompts` imports by name when the example
# is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.prompts import PromptParts, buildPrompt, estimateTokens, promptHash

PARTS: PromptParts = {
    "role": "You are the triage assistant for Kestrel, a ticketing system.",
    "task": "Read the ticket and return one label: bug, question or feature-request.",
    "context": (
        "A bug is something that used to work and no longer does. A question asks how to do "
        "something. A feature request asks for behaviour that does not exist yet."
    ),
    "examples": [
        {
            "input": "The export button crashes when I pick a date range.",
            "output": "bug (a crash on a working action)",
        },
        {
            "input": "How do I add a teammate?",
            "output": "question (asks how, nothing broken)",
        },
    ],
    "constraints": [
        "Return one label and nothing else.",
        "Return JSON with the keys label, confidence and reason.",
        "If the ticket is ambiguous, pick the label for what the sender is asking for.",
    ],
    "outputFormat": '{"label": "bug" | "question" | "feature-request", "confidence": 0.0, "reason": "one sentence"}',
}

PRICE_PER_MILLION_TOKENS = 2.0

built = buildPrompt(PARTS, {"pricePerMillionTokens": PRICE_PER_MILLION_TOKENS})

# region anatomy
print(built["text"])
print()
print("Sections, in the order they were assembled:")
for section in built["sections"]:
    print(f"  {section['name']:<14} {section['tokens']} tokens")
print()
print(f"Whole prompt: {built['tokens']} tokens (estimated)")
print(
    f"Cost at ${PRICE_PER_MILLION_TOKENS:.2f} per million input tokens: ${built['estimatedCost']:.6f}"
)
print(f"Content hash: {promptHash(PARTS)}")
print(
    f"A blank prompt is {estimateTokens('')} tokens; the role line alone is "
    f"{estimateTokens(PARTS['role'])} tokens."
)
# endregion anatomy
