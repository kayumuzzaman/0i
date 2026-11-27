#!/usr/bin/env python3
"""
Precompute script for Chapter 9: Open, Local and In-Browser Models
Writes an authored EXAMPLE chat session and reference tables for the playground (offline).
Outputs: assets/data/chapter09-browser-model.js
         assets/data/chapter09-{quantisation,chat-templates}.js
         assets/data/chapter09-recording.json  (the lab's recorded Ollama stream and browser chunks)

Nothing here runs or downloads a model. The session text, token counts and timings are authored
(EXAMPLE). The ONNX file sizes and the chat-template strings come from primary sources (facts
ch9-qwen-onnx-sizes, ch9-template-examples, ch9-quant-memory in data/facts.json).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path


REPO_ROOT = Path(__file__).parent.parent.parent
ASSETS_DATA = REPO_ROOT / "assets" / "data"
sys.path.insert(0, str(Path(__file__).parent))
from common import emit_js, guard_live  # noqa: E402


def chunks_of(text: str) -> list[str]:
    """Word-sized pieces that stand in for streamed tokens; joining them gives back the text."""
    return re.findall(r"\s*\S+", text)


# (user prompt, assistant reply, authored token count, authored first-token ms, authored total ms)
TURNS = [
    (
        "In one sentence, what does quantisation do to a model?",
        "Quantisation stores a model's weights in fewer bits, so the model takes less memory, usually at some cost in accuracy.",
        24, 410, 1150,
    ),
    (
        "Why does the same chat look different to different models?",
        "Each model was trained with its own chat template, so the control tokens that mark who is speaking differ from one model to the next.",
        28, 380, 1290,
    ),
    (
        "Write a three-line poem about running a model in a browser.",
        "No server needed\nThe weights load into my tab\nTokens bloom offline",
        18, 360, 920,
    ),
]


def build_session() -> dict:
    messages: list[dict] = []
    total_tokens = 0
    total_ms = 0
    for prompt, reply, tokens, first_ms, total in TURNS:
        pieces = chunks_of(reply)
        assert "".join(pieces) == reply
        messages.append({"role": "user", "content": prompt})
        messages.append({
            "role": "assistant",
            "content": reply,
            "chunks": pieces,
            "tokens": tokens,
            "first_token_ms": first_ms,
            "timing_ms": total,
        })
        total_tokens += tokens
        total_ms += total
    return {
        "model": "onnx-community/Qwen2.5-0.5B-Instruct",
        "dtype": "q4",
        "device": "webgpu",
        "timestamp": "2026-11-19",
        "kind": "EXAMPLE: authored replay shaped like a Transformers.js session; no model was run",
        "messages": messages,
        "summary": {
            "assistant_replies": len(TURNS),
            "total_tokens": total_tokens,
            "total_time_ms": total_ms,
            "avg_tokens_per_second": round(total_tokens / (total_ms / 1000), 1),
        },
    }


# File sizes in bytes read from the Hugging Face Hub API on 2026-11-19 (fact ch9-qwen-onnx-sizes).
ONNX_FILES = [
    {"dtype": "fp32", "file": "onnx/model.onnx", "bytes": 1993796793},
    {"dtype": "fp16", "file": "onnx/model_fp16.onnx", "bytes": 997354499},
    {"dtype": "int8", "file": "onnx/model_int8.onnx", "bytes": 512096557},
    {"dtype": "q4", "file": "onnx/model_q4.onnx", "bytes": 786156820},
    {"dtype": "q4f16", "file": "onnx/model_q4f16.onnx", "bytes": 483003582},
]

QUANTISATION_DATA = {
    "model": "onnx-community/Qwen2.5-0.5B-Instruct",
    "onnx_files": ONNX_FILES,
    "weight_fraction_of_bf16": {
        "16": [1.0, 1.0],
        "8": [0.5, 0.5],
        "4": [0.25, 0.31],
    },
    "methods": [
        {
            "method": "bnb",
            "name": "bitsandbytes",
            "description": "Quantises while loading: pass a BitsAndBytesConfig (for example load_in_4bit=True) to from_pretrained.",
            "bits_options": [4],
            "bits_note": "The checked page shows 4-bit loading; check the method's own page for others.",
            "typical_size_reduction": {},
            "typical_quality_loss": {},
        },
        {
            "method": "GPTQ",
            "name": "GPTQ",
            "description": "Calibrates on a dataset while the model loads.",
            "bits_options": [],
            "bits_note": "Bit widths are not stated on the checked page.",
            "typical_size_reduction": {},
            "typical_quality_loss": {},
        },
        {
            "method": "AWQ",
            "name": "AWQ",
            "description": "Can only be loaded from an already quantised checkpoint; quantise it first with the method's own library.",
            "bits_options": [],
            "bits_note": "Bit widths are not stated on the checked page.",
            "typical_size_reduction": {},
            "typical_quality_loss": {},
        },
        {
            "method": "GGUF",
            "name": "GGUF",
            "description": "One file that holds weights, config and tokeniser (the llama.cpp ecosystem). Transformers dequantises most GGUF models to full precision when it loads them.",
            "bits_options": [4],
            "bits_note": "The checked page's example file is Q4_K_M, a 4-bit type; GGUF files come in several types.",
            "typical_size_reduction": {},
            "typical_quality_loss": {},
        },
    ],
    "notes": "Quality loss depends on the model, the method and the task, and no source checked here gives a portable figure, so none is listed. Measure it on your own prompts (exercise 09.3).",
}

# Each role has a format string with {content}; bos opens the text; generation opens the next assistant reply.
CHAT_TEMPLATES_DATA = {
    "templates": {
        "chatml": {
            "name": "im_start / im_end blocks",
            "template": "<|im_start|>{role}\\n{content}<|im_end|>\\n",
            "bos": "",
            "roles": {
                "system": "<|im_start|>system\n{content}<|im_end|>\n",
                "user": "<|im_start|>user\n{content}<|im_end|>\n",
                "assistant": "<|im_start|>assistant\n{content}<|im_end|>\n",
            },
            "generation": "<|im_start|>assistant\n",
            "special_tokens": ["<|im_start|>", "<|im_end|>"],
            "source_note": "The format Transformers' chat-template guide shows for add_generation_prompt.",
        },
        "zephyr": {
            "name": "Zephyr-7B-beta",
            "template": "<|role|>\\n{content}</s>\\n",
            "bos": "",
            "roles": {
                "system": "<|system|>\n{content}</s>\n",
                "user": "<|user|>\n{content}</s>\n",
                "assistant": "<|assistant|>\n{content}</s>\n",
            },
            "generation": "<|assistant|>\n",
            "special_tokens": ["<|system|>", "<|user|>", "<|assistant|>", "</s>"],
            "source_note": "Matches the Zephyr-7B-beta output in Transformers' chat-template guide.",
        },
        "mistral": {
            "name": "Mistral-7B-Instruct-v0.1",
            "template": "<s>[INST] {content} [/INST]reply</s> ",
            "bos": "<s>",
            "roles": {
                "system": "[INST] {content} [/INST]",
                "user": "[INST] {content} [/INST]",
                "assistant": "{content}</s> ",
            },
            "generation": "",
            "special_tokens": ["<s>", "</s>", "[INST]", "[/INST]"],
            "source_note": "Matches the Mistral-7B-Instruct-v0.1 output in Transformers' chat-template guide. This simplified form treats a system message like a user turn; the model's real template decides that itself.",
        },
    },
    "notes": "A simplified teaching format: one string per role. Real chat templates are Jinja programs stored with the tokenizer; apply_chat_template runs them.",
}


# The lab's recording: the same conversation as one Ollama stream and as browser chunks (EXAMPLE).
LAB_REPLY = "Quantisation stores a model's weights in fewer bits, which shrinks its memory footprint at some cost in accuracy."
LAB_BROWSER_REPLY = "Quantisation keeps a model's weights in fewer bits, so it needs less memory, usually at a small cost in quality."
LAB_MESSAGES = [
    {"role": "system", "content": "You are a concise assistant."},
    {"role": "user", "content": "In one sentence, what does quantisation do to a model?"},
]


def build_recording() -> dict:
    pieces = chunks_of(LAB_REPLY)
    created = "2026-11-19T10:00:00Z"
    lines = [
        {
            "model": "llama3.2:1b",
            "created_at": created,
            "message": {"role": "assistant", "content": piece},
            "done": False,
        }
        for piece in pieces
    ]
    lines.append({
        "model": "llama3.2:1b",
        "created_at": created,
        "message": {"role": "assistant", "content": ""},
        "done": True,
        "done_reason": "stop",
        "prompt_eval_count": 31,
        "eval_count": len(pieces),
        "eval_duration": len(pieces) * 25_000_000,
    })
    return {
        "provenance": "EXAMPLE recording: authored to match the shape of Ollama's /api/chat stream and a Transformers.js reply; not model measurements",
        "messages": LAB_MESSAGES,
        "ollama_lines": [json.dumps(line) for line in lines],
        "browser_chunks": chunks_of(LAB_BROWSER_REPLY),
    }


def record_transformers_js_session() -> dict:
    """Offline only: the authored EXAMPLE session. Nothing is downloaded or run."""
    return build_session()


def generate_browser_model_js(session: dict) -> str:
    return emit_js("CHAPTER_09_BROWSER_MODEL", session,
                   "replayable in-browser chat session for Chapter 9 (authored, not recorded from a model run).",
                   "browser-model.py")


def generate_quantisation_js(data: dict) -> str:
    return emit_js("CHAPTER_09_QUANTISATION", data,
                   "quantisation reference for Chapter 9. onnx_files are file sizes read from the Hugging Face Hub (fact ch9-qwen-onnx-sizes); the rest is authored.",
                   "browser-model.py")


def generate_chat_templates_js(data: dict) -> str:
    return emit_js("CHAPTER_09_CHAT_TEMPLATES", data,
                   "chat template shapes for Chapter 9 (simplified; strings match fact ch9-template-examples).",
                   "browser-model.py")


def main():
    parser = argparse.ArgumentParser(description="Precompute Chapter 9 data (EXAMPLE data, offline)")
    parser.add_argument("--output-dir", default=str(ASSETS_DATA), help="Output directory")
    args = parser.parse_args()
    guard_live("browser-model.py")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, text in (
        ("chapter09-browser-model.js", generate_browser_model_js(record_transformers_js_session())),
        ("chapter09-quantisation.js", generate_quantisation_js(QUANTISATION_DATA)),
        ("chapter09-chat-templates.js", generate_chat_templates_js(CHAT_TEMPLATES_DATA)),
        ("chapter09-recording.json", json.dumps(build_recording(), indent=2) + "\n"),
    ):
        (output_dir / name).write_text(text, encoding="utf-8")
        print(f"Written: {name}")


if __name__ == "__main__":
    main()
