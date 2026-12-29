"""Chapter 27's chat-template example: one Kestrel ticket, turned into training text.

A chat model was trained on text laid out by its own *chat template*: the
markers between turns, the newlines, and a default system prompt when you give
none. Fine-tuning text has to be laid out the same way, or the model learns a
format it will never be shown at inference. In real code the template comes
from the model's tokenizer (``tokenizer.apply_chat_template``). This example
cannot load a tokenizer (that needs ``transformers`` and a download), so it
uses a stub of one template: the plain-message branch of the Qwen2.5 template,
as published in ``Qwen/Qwen2.5-0.5B-Instruct``'s ``tokenizer_config.json``
(checked 27 December 2026). The stub knows no tools and no images.

It prints three things:

1. the ticket rendered by the template, ready to train on;
2. which tokens the loss is computed on: the assistant's reply only, found by
   rendering the prompt alone with ``add_generation_prompt`` and taking what
   the full conversation adds after it (the prompt-completion split TRL's
   SFTTrainer uses);
3. two mistakes, measured: a hand-written ChatML string that skips the default
   system prompt, and a loss over every token.

The token counts come from a stub tokenizer (words, single spaces and
newlines, punctuation, and the two special markers), not from Qwen's real
byte-pair tokenizer, so they show the *proportions*, not Qwen's counts.

Run it with ``uv run python examples/27/chat_template.py``. The output is
recorded in ``chat_template.txt``, and the TypeScript twin prints the same
lines.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

TICKETS = Path(__file__).resolve().parents[3] / "shared" / "kestrel" / "full" / "tickets.jsonl"

# region template
#: What the Qwen2.5 template inserts when the conversation has no system turn.
DEFAULT_SYSTEM = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant."


def render(messages: list[dict[str, str]], add_generation_prompt: bool) -> str:
    """The plain-message branch of the Qwen2.5 chat template."""
    out = ""
    if messages[0]["role"] != "system":
        out += f"<|im_start|>system\n{DEFAULT_SYSTEM}<|im_end|>\n"
    for m in messages:
        out += f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n"
    if add_generation_prompt:
        out += "<|im_start|>assistant\n"
    return out


#: A stub tokenizer: the two markers whole, then words, single whitespace
#: characters and single punctuation marks. Real tokenizers are byte-pair.
TOKEN = re.compile(r"<\|im_start\|>|<\|im_end\|>|\w+|\s|[^\w\s]")


def tokenize(text: str) -> list[str]:
    return TOKEN.findall(text)
# endregion template


SYSTEM = (
    "You triage Kestrel support tickets. Reply with one JSON object with the "
    "keys category, priority and route, and nothing else."
)


def first_train_ticket() -> dict[str, object]:
    for line in TICKETS.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            row = json.loads(line)
            if row["split"] == "train":
                return row
    raise RuntimeError("no train ticket")


def to_messages(ticket: dict[str, object]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """A ticket as a prompt (system + user) and a completion (assistant)."""
    labels = ticket["labels"]
    assert isinstance(labels, dict)
    answer = json.dumps(
        {"category": labels["category"], "priority": labels["priority"], "route": labels["route"]},
        separators=(",", ":"),
    )
    prompt = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": f"Subject: {ticket['subject']}\n\n{ticket['body']}"},
    ]
    return prompt, [{"role": "assistant", "content": answer}]


def main() -> None:
    ticket = first_train_ticket()
    prompt, completion = to_messages(ticket)

    # region split
    full = render(prompt + completion, add_generation_prompt=False)
    prefix = render(prompt, add_generation_prompt=True)
    if not full.startswith(prefix):
        raise RuntimeError("the full render does not start with the prompt render")
    target = full[len(prefix):]
    tokens = tokenize(full)
    trained = tokenize(target)
    # endregion split

    print(f"Ticket {ticket['id']} ({ticket['split']} split), rendered with the Qwen2.5 template:")
    print("-" * 60)
    print(full, end="")
    print("-" * 60)
    print(f"Tokens in the example (stub tokenizer): {len(tokens)}")
    shown = target.replace("\n", "\\n")
    print(f"Tokens the loss is computed on: {len(trained)}, the text {shown}")
    print(f"Share of tokens that are trained: {100 * len(trained) / len(tokens):.1f}%")
    print()

    # region mistakes
    # Mistake 1: hand-written ChatML, with no system turn and no newline after
    # each closing marker. The model is then trained on one layout and served
    # (through apply_chat_template) with another.
    user_only = [prompt[1], completion[0]]
    hand = "".join(f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>" for m in user_only)
    served = render(user_only, add_generation_prompt=False)
    at = next(i for i, (a, b) in enumerate(zip(hand, served, strict=False)) if a != b)
    print("Mistake 1: hand-written ChatML with no system turn")
    print(f"  the template's text and the hand-written text part at character {at}")
    print(f"  template: {json.dumps(served[at:at + 30])}")
    print(f"  by hand:  {json.dumps(hand[at:at + 30])}")

    # Mistake 2: the loss on every token. Most of the gradient then teaches the
    # model to predict the system prompt and the ticket, not the answer.
    print("Mistake 2: computing the loss on every token")
    wasted = len(tokens) - len(trained)
    print(f"  {wasted} of the {len(tokens)} tokens are prompt, so {100 * wasted / len(tokens):.1f}% of")
    print("  the loss would go on predicting the prompt, not the answer")
    # endregion mistakes


if __name__ == "__main__":
    main()
