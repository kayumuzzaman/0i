# pyright: basic, reportMissingImports=false
# (torch, transformers, peft, trl and datasets are not in the book's environment)
"""Step 4a: write a prediction file for the held-out tickets.

NOT RUN FOR THIS BOOK. The ``transformers`` route needs torch, transformers and
peft (pinned in ``../requirements.txt``) and the model download; the
``--ollama`` route needs a running Ollama with the merged model imported
(step 5). Neither ran on the book's machine, so the book shows no
predictions and no scores from them. The repository's run-untested.yml check runs
the ``transformers`` route on a CPU for 4 tickets (``--limit 4``), with the base
model and with the adapter of its short smoke run of train.py, to show that it
writes one row per ticket; the ``--ollama`` route is not run. The code follows
the documented APIs of the pinned versions, checked on 27 December 2026:
``apply_chat_template`` with ``add_generation_prompt=True`` and
``return_dict=True``, greedy ``generate``, ``PeftModel.from_pretrained``, and
Ollama's OpenAI-compatible ``/v1/chat/completions`` endpoint.

    python predict.py data before.jsonl                      # the base model
    python predict.py data after.jsonl --adapter out/kestrel-triage-lora
    python predict.py data ollama.jsonl --ollama kestrel-triage

Then score them all at once: ``python evaluate.py before.jsonl after.jsonl ollama.jsonl``.
Greedy decoding (``do_sample=False``, ``temperature`` 0 for Ollama) makes the
comparison about the weights, not about the sampling.
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path
from typing import Any

from config import MODEL_ID


def records(data_dir: str) -> list[dict[str, Any]]:
    rows = Path(data_dir, "test.jsonl").read_text(encoding="utf-8").splitlines()
    return [json.loads(r) for r in rows if r.strip()]


def with_transformers(prompts: list[list[dict[str, str]]], adapter: str | None) -> list[str]:
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    # from_pretrained loads onto the CPU, so move the model to the GPU if there is one.
    device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModelForCausalLM.from_pretrained(MODEL_ID)
    if adapter:
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, adapter)
    model.to(device).eval()
    out: list[str] = []
    for messages in prompts:
        inputs = tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, tokenize=True, return_dict=True, return_tensors="pt"
        ).to(model.device)
        generated = model.generate(**inputs, max_new_tokens=48, do_sample=False)
        new_tokens = generated[0][inputs["input_ids"].shape[1]:]
        out.append(tokenizer.decode(new_tokens, skip_special_tokens=True))
    return out


def with_ollama(prompts: list[list[dict[str, str]]], model: str) -> list[str]:
    out: list[str] = []
    for messages in prompts:
        body = json.dumps({"model": model, "messages": messages, "temperature": 0, "max_tokens": 48}).encode()
        request = urllib.request.Request(
            "http://localhost:11434/v1/chat/completions", data=body, headers={"Content-Type": "application/json"}
        )
        with urllib.request.urlopen(request, timeout=120) as response:
            reply = json.load(response)
        out.append(reply["choices"][0]["message"]["content"])
    return out


def at_least_one(text: str) -> int:
    n = int(text)
    if n < 1:
        raise argparse.ArgumentTypeError(f"must be 1 or more, not {n}")
    return n


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("data_dir")
    parser.add_argument("out")
    parser.add_argument("--adapter")
    parser.add_argument("--ollama")
    parser.add_argument("--limit", type=at_least_one, help="only the first N held-out tickets: a quick smoke run, not a score")
    args = parser.parse_args()
    # The ids are in the order data.py wrote the test split; the record holds no id.
    from data import load_tickets, prepare

    tickets = prepare(load_tickets())["test"]
    rows = records(args.data_dir)
    if len(rows) != len(tickets):
        raise SystemExit("the data folder was written from a different ticket file")
    if args.limit is not None:
        tickets, rows = tickets[: args.limit], rows[: args.limit]
    prompts = [r["prompt"] for r in rows]
    texts = with_ollama(prompts, args.ollama) if args.ollama else with_transformers(prompts, args.adapter)
    lines = [json.dumps({"id": t["id"], "text": text}) for t, text in zip(tickets, texts, strict=True)]
    Path(args.out).write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
