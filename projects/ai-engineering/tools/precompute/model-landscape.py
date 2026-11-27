#!/usr/bin/env python3
"""
Precompute script for Chapter 6: Model Landscape.

Writes the model catalogue the Chapter 6 playgrounds and examples read. Offline: no network, no model.

Every price, context size, licence and capability below was read from the provider's own page on
2026-11-19 and is backed by a `ch6-*` entry in data/facts.json (see each model's `facts`). Nothing is
invented: a value the page did not show is `None` (the playgrounds show it as "not confirmed").
The one non-provider number is `qualityScore`, the Artificial Analysis Intelligence Index snapshot
(fact `ch6-aa-index`): a third-party composite, measured at differing effort settings.

Outputs: assets/data/chapter06-{models,benchmarks,leaderboards}.js and chapter06-catalogue.json
(the same models and licences as JSON, for the TypeScript and Python code).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).parent.parent.parent
ASSETS_DATA = REPO_ROOT / "assets" / "data"
sys.path.insert(0, str(Path(__file__).parent))
from common import CHECKED, assignment, emit_js, guard_live  # noqa: E402

TEXT_IMAGE = ["text", "image"]
IDX = "ch6-aa-index"


def model(
    id: str,
    provider: str,
    family: str,
    *,
    index: int | None = None,
    index_setting: str | None = None,
    price: tuple[float, float, float | None] | None = None,
    long: tuple[int, float, float, float | None, str] | None = None,
    context: int | None = None,
    max_output: int | None = None,
    licence: str = "api-only",
    weights: bool | None = None,
    modalities: list[str] | None = None,
    roles: list[str] | None = None,
    facts: list[str],
    notes: str = "",
) -> dict[str, Any]:
    price_in, price_out, price_cached = price if price else (None, None, None)
    long_context = None
    if long:
        above, l_in, l_out, l_cached, scope = long
        long_context = {
            "aboveTokens": above,
            "priceIn": l_in,
            "priceOut": l_out,
            "priceCachedIn": l_cached,
            "scope": scope,
        }
    return {
        "id": id,
        "provider": provider,
        "family": family,
        "qualityScore": index,
        "qualitySetting": index_setting,
        "priceIn": price_in,
        "priceOut": price_out,
        "priceCachedIn": price_cached,
        "longContext": long_context,
        "contextWindow": context,
        "maxOutput": max_output,
        "licence": licence,
        "openWeights": weights,
        "modalities": modalities or [],
        "roles": roles or [],
        "benchmarkScores": {"intelligenceIndex": index} if index is not None else {},
        "facts": facts + ([IDX] if index is not None else []),
        "notes": notes,
    }


MODELS: list[dict[str, Any]] = [
    model("claude-fable-5-2", "anthropic", "Claude Fable 5.2", index=65, index_setting="Max, default fallback",
          price=(8.0, 40.0, 0.20), context=1_000_000, max_output=128_000, modalities=TEXT_IMAGE,
          roles=["hardest"], facts=["ch6-claude-lineup", "ch6-claude-roles", "ch6-claude-cache-read"],
          notes="Cache reads are priced at $0.20 per million tokens on Anthropic's pricing page."),
    model("claude-opus-5-5", "anthropic", "Claude Opus 5.5", index=59, index_setting="Max, default fallback",
          price=(4.0, 20.0, 0.20), context=1_000_000, max_output=128_000, modalities=TEXT_IMAGE,
          roles=["hardest"], facts=["ch6-claude-lineup", "ch6-claude-roles", "ch6-claude-cache-read"]),
    model("claude-sonnet-5-5", "anthropic", "Claude Sonnet 5.5", index=55, index_setting="Max, default fallback",
          price=(2.0, 10.0, 0.10), context=1_000_000, max_output=128_000, modalities=TEXT_IMAGE,
          roles=["everyday"], facts=["ch6-claude-lineup", "ch6-claude-roles", "ch6-claude-cache-read", "ch6-claude-ids"]),
    model("claude-haiku-5-5", "anthropic", "Claude Haiku 5.5", index=36, index_setting="Max",
          price=(0.10, 0.50, 0.01), long=(100_000, 0.50, 2.50, 0.05, "request"),
          context=1_000_000, max_output=128_000, modalities=TEXT_IMAGE, roles=["high-volume"],
          facts=["ch6-claude-lineup", "ch6-claude-roles", "ch6-claude-cache-read", "ch6-claude-haiku-long"],
          notes="Prompts over 100,000 tokens pay the higher prices for the whole request."),
    model("gpt-6.2-astra", "openai", "GPT-6.2 Astra", index=62, index_setting="Max",
          price=(8.0, 40.0, 0.40), long=(272_000, 16.0, 60.0, 0.80, "unconfirmed"),
          context=1_050_000, max_output=128_000, modalities=TEXT_IMAGE, roles=["hardest"],
          facts=["ch6-openai-lineup", "ch6-openai-pricing"]),
    model("gpt-6.2-sol", "openai", "GPT-6.2 Sol", index=57, index_setting="Max",
          price=(2.0, 10.0, 0.10), long=(272_000, 4.0, 15.0, 0.20, "unconfirmed"),
          context=1_050_000, max_output=128_000, modalities=TEXT_IMAGE, roles=["everyday"],
          facts=["ch6-openai-lineup", "ch6-openai-pricing"]),
    model("gpt-6.1-terra", "openai", "GPT-6.1 Terra", index=51, index_setting="Max",
          price=(1.0, 5.0, 0.05), long=(272_000, 2.0, 7.5, 0.10, "unconfirmed"),
          context=1_050_000, max_output=128_000, modalities=TEXT_IMAGE, roles=["everyday"],
          facts=["ch6-openai-lineup", "ch6-openai-pricing"]),
    model("gpt-6-luna", "openai", "GPT-6 Luna",
          price=(0.10, 0.50, 0.01), long=(272_000, 0.20, 0.75, 0.02, "unconfirmed"),
          context=1_050_000, max_output=128_000, modalities=TEXT_IMAGE, roles=["high-volume"],
          facts=["ch6-openai-lineup", "ch6-openai-pricing"]),
    model("gemini-4-neon", "google", "Gemini 4 Neon", index=61, index_setting="Xhigh",
          price=(3.0, 15.0, 0.15), context=1_000_000, facts=["ch6-gemini-pricing"],
          notes="Only the price page was read for this model; modalities and output limit are not confirmed."),
    model("gemini-4-hydrogen", "google", "Gemini 4 Hydrogen", index=54, index_setting="Xhigh",
          price=(1.5, 7.5, 0.075), context=1_048_576, max_output=65_536,
          modalities=["text", "image", "audio", "video"], facts=["ch6-gemini-pricing", "ch6-gemini-hydrogen"],
          notes="Flat price across the whole window; no explicit caching."),
    model("deepseek-flash", "deepseek", "DeepSeek V4.1 Flash",  index=33, index_setting="Max",
          price=(0.30, 1.20, 0.006), context=1_000_000, max_output=384_000, licence="mit", weights=True,
          facts=["ch6-deepseek-pricing", "ch6-deepseek-licence", "ch6-mit-licence"],
          notes="Peak-hour prices; off-peak prices are half. Weights are on Hugging Face under MIT."),
    model("deepseek-v4-pro", "deepseek", "DeepSeek V4 Pro",
          price=(1.32, 3.96, 0.044), context=1_000_000, max_output=384_000, licence="unconfirmed",
          facts=["ch6-deepseek-pricing", "ch6-deepseek-licence"],
          notes="Peak-hour prices. The licence and weights status were not confirmed."),
    model("gemma-4-31b", "google", "Gemma 4 31B", context=256_000, licence="apache-2.0", weights=True,
          modalities=TEXT_IMAGE, facts=["ch6-gemma-4", "ch6-apache-2"],
          notes="Open weights; no first-party API price. You supply the hardware."),
    model("qwen3.8-27b", "alibaba", "Qwen3.8 27B", context=262_144, licence="apache-2.0", weights=True,
          modalities=["text", "image", "video"], facts=["ch6-qwen-3-8", "ch6-apache-2"],
          notes="Open weights; context extends to 1,000,000 tokens with YaRN scaling."),
    model("mistral-large-4", "mistral", "Mistral Large 4", price=(0.70, 2.10, 0.07), licence="mistral-eco", weights=True,
          facts=["ch6-mistral-catalogue", "ch6-mistral-pricing"], notes="Terms of the Mistral licence are not summarised here; read them."),
    model("mistral-small-4", "mistral", "Mistral Small 4", price=(0.15, 0.60, 0.015), licence="apache-2.0",
          facts=["ch6-mistral-catalogue", "ch6-mistral-pricing", "ch6-apache-2"], notes="Licence confirmed; open-weights status not shown on the page."),
    model("command-a-plus-05-2026", "cohere", "Cohere Command A Plus", context=128_000, max_output=64_000,
          licence="unconfirmed", facts=["ch6-cohere-models"], notes="No price or licence found."),
    model("muse-spark-open", "meta", "Meta Muse Spark Open", licence="unconfirmed", weights=True,
          facts=["ch6-meta-open"], notes="Described as an 816B open-weight model; licence not stated on Meta's page."),
]

PROVIDERS = [
    {"id": "alibaba", "name": "Alibaba (Qwen)", "docs": "https://huggingface.co/Qwen/Qwen3.8-27B"},
    {"id": "anthropic", "name": "Anthropic", "docs": "https://platform.claude.com/docs/en/models/overview"},
    {"id": "cohere", "name": "Cohere", "docs": "https://docs.cohere.com/docs/models"},
    {"id": "deepseek", "name": "DeepSeek", "docs": "https://api-docs.deepseek.com/quick_start/pricing"},
    {"id": "google", "name": "Google (Gemini, Gemma)", "docs": "https://aistudio.google.com/docs/pricing"},
    {"id": "meta", "name": "Meta", "docs": "https://dev.meta.ai/"},
    {"id": "mistral", "name": "Mistral", "docs": "https://docs.mistral.ai/inference/pricing"},
    {"id": "openai", "name": "OpenAI", "docs": "https://developers.openai.com/api/docs/models"},
]

# commercial: True only where the licence text is confirmed to allow it; None means "not confirmed".
LICENCES = {
    "api-only": {"label": "API only (provider terms)", "commercial": None,
                 "description": "No weights to download. What you may do is set by the provider's terms of service, which this book did not review."},
    "apache-2.0": {"label": "Apache 2.0", "commercial": True,
                   "description": "Permissive: copy, modify and distribute, with a patent grant. Keep the notices and pass on the licence."},
    "mit": {"label": "MIT", "commercial": True,
            "description": "Permissive: use, modify, publish and sell, if you keep the copyright and permission notice."},
    "mistral-eco": {"label": "Mistral Ecosystem Open Weight License", "commercial": None,
                    "description": "Named on Mistral's model page. Its commercial-use terms were not confirmed; read the licence."},
    "unconfirmed": {"label": "Not confirmed", "commercial": None,
                    "description": "The provider page checked does not state a licence."},
}


def generate_models_js() -> str:
    desc = ("Model catalogue for Chapter 6 (prices in USD per million tokens, checked 2026-11-19 against each provider's "
            "own page; null = not confirmed; qualityScore = Artificial Analysis Intelligence Index snapshot, not a ranking).")
    return (
        emit_js("CHAPTER_06_MODELS", MODELS, desc, "model-landscape.py", sourced=True)
        + assignment("CHAPTER_06_PROVIDERS", PROVIDERS)
        + assignment("CHAPTER_06_LICENCES", LICENCES)
    )


def generate_benchmarks_js() -> str:
    desc = "Benchmark scores for Chapter 6: the one Artificial Analysis Intelligence Index snapshot (third-party, mixed effort settings)."
    data = {
        m["id"]: {"intelligenceIndex": m["qualityScore"], "setting": m["qualitySetting"]}
        for m in MODELS
        if m["qualityScore"] is not None
    }
    return emit_js("CHAPTER_06_BENCHMARKS", data, desc, "model-landscape.py", sourced=True)


def generate_leaderboards_js() -> str:
    desc = "Leaderboards for Chapter 6, ranked from the dated values in chapter06-models.js (a snapshot, not a verdict)."
    scored = sorted((m for m in MODELS if m["qualityScore"] is not None), key=lambda m: -m["qualityScore"])
    priced = sorted((m for m in MODELS if m["priceOut"] is not None), key=lambda m: (m["priceOut"], m["id"]))
    sized = sorted((m for m in MODELS if m["contextWindow"] is not None), key=lambda m: (-m["contextWindow"], m["id"]))
    boards = {
        "intelligenceIndex": [{"id": m["id"], "family": m["family"], "score": m["qualityScore"]} for m in scored],
        "priceOut": [{"id": m["id"], "family": m["family"], "priceOut": m["priceOut"]} for m in priced],
        "contextWindow": [{"id": m["id"], "family": m["family"], "contextWindow": m["contextWindow"]} for m in sized],
    }
    return emit_js("CHAPTER_06_LEADERBOARDS", boards, desc, "model-landscape.py", sourced=True)


def generate_catalogue_json() -> str:
    return json.dumps({"checked": CHECKED, "models": MODELS, "licences": LICENCES}, indent=2) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Precompute Chapter 6 model landscape data (offline)")
    parser.add_argument("--output-dir", default=str(ASSETS_DATA), help="Output directory")
    args = parser.parse_args()
    guard_live("model-landscape.py")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, text in (
        ("chapter06-models.js", generate_models_js()),
        ("chapter06-benchmarks.js", generate_benchmarks_js()),
        ("chapter06-leaderboards.js", generate_leaderboards_js()),
        ("chapter06-catalogue.json", generate_catalogue_json()),
    ):
        (output_dir / name).write_text(text, encoding="utf-8")
        print(f"Written: {name}")


if __name__ == "__main__":
    main()
