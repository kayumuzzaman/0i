"""EXAMPLE: one chat under three chat templates. The strings match the ones Transformers' chat-template
guide shows; the format here (one string per role) is a simplification of the real Jinja templates."""

import json
from typing import TypedDict


class Template(TypedDict):
    bos: str
    roles: dict[str, str]
    generation: str


templates: dict[str, Template] = {
    "im_start blocks": {
        "bos": "",
        "roles": {
            "system": "<|im_start|>system\n{content}<|im_end|>\n",
            "user": "<|im_start|>user\n{content}<|im_end|>\n",
            "assistant": "<|im_start|>assistant\n{content}<|im_end|>\n",
        },
        "generation": "<|im_start|>assistant\n",
    },
    "Zephyr-7B-beta": {
        "bos": "",
        "roles": {
            "system": "<|system|>\n{content}</s>\n",
            "user": "<|user|>\n{content}</s>\n",
            "assistant": "<|assistant|>\n{content}</s>\n",
        },
        "generation": "<|assistant|>\n",
    },
    "Mistral-7B-Instruct-v0.1": {
        "bos": "<s>",
        "roles": {
            "system": "[INST] {content} [/INST]",
            "user": "[INST] {content} [/INST]",
            "assistant": "{content}</s> ",
        },
        "generation": "",
    },
}

messages = [
    {"role": "user", "content": "Hello, how are you?"},
    {"role": "assistant", "content": "I'm doing great."},
    {"role": "user", "content": "Say hi."},
]


# region render
def render(t: Template, chat: list[dict[str, str]]) -> str:
    # replace(), not format(): a message may contain braces.
    body = [t["roles"][m["role"]].replace("{content}", m["content"]) for m in chat]
    return t["bos"] + "".join(body) + t["generation"]


# endregion render


for name, template in templates.items():
    print(f"{name}:")
    print(f"  {json.dumps(render(template, messages))}")
