"""Chapter 25: what an image costs, by each provider's published rule.

    python examples/25/vision_budget.py

Every rule below is transcribed from the provider's documentation, checked
27 December 2026, and is checked here against the worked examples that the
documentation itself prints. Nothing is sent to a model: these are the
numbers you budget with before you send anything.
"""

from __future__ import annotations

import math
from typing import Any


# region openai
def openai_patch_tokens(w: int, h: int, budget: int = 2500, multiplier: float = 1.2) -> dict[str, Any]:
    """OpenAI patch-based models: 32 px patches, a patch budget, a multiplier."""
    def patches(a: int, b: int) -> int:
        return math.ceil(a / 32) * math.ceil(b / 32)

    rw, rh = w, h
    if patches(w, h) > budget:
        # The guide's shrink factor, then a small adjustment until it fits.
        scale = math.sqrt((32 * 32 * budget) / (w * h))
        rw, rh = math.floor(w * scale), math.floor(h * scale)
        while patches(rw, rh) > budget:
            scale -= 0.0001
            rw, rh = math.floor(w * scale), math.floor(h * scale)
    return {"size": f"{rw}x{rh}", "tokens": math.ceil(patches(rw, rh) * multiplier)}


def openai_tile_tokens(w: int, h: int, base: int = 85, per_tile: int = 170) -> dict[str, Any]:
    """OpenAI tile-based models (gpt-4o, gpt-4.1): 85 base + 170 per 512 px tile."""
    fit = min(1, 2048 / w, 2048 / h)
    rw, rh = math.floor(w * fit), math.floor(h * fit)
    if min(rw, rh) > 768:
        f = 768 / min(rw, rh)
        rw, rh = (768, math.floor(rh * f)) if rw <= rh else (math.floor(rw * f), 768)
    return {"size": f"{rw}x{rh}", "tokens": base + math.ceil(rw / 512) * math.ceil(rh / 512) * per_tile}
# endregion openai


# region claude
def claude_tokens(w: int, h: int, tier: str) -> dict[str, Any]:
    """Claude: 28 px visual tokens, a long-edge cap and a token cap per tier."""
    max_edge, max_tokens = (2576, 4784) if tier == "high" else (1568, 1568)

    def tokens(a: int, b: int) -> int:
        return math.ceil(a / 28) * math.ceil(b / 28)

    if max(w, h) <= max_edge and tokens(w, h) <= max_tokens:
        return {"size": "not resized", "tokens": tokens(w, h)}
    # Keep the aspect ratio: the largest long edge whose short edge fits the cap.
    wide = w >= h
    long, short = (w, h) if wide else (h, w)
    for edge in range(min(max_edge, long), 0, -1):
        other = math.floor(edge * short / long + 0.5)
        rw, rh = (edge, other) if wide else (other, edge)
        if tokens(rw, rh) <= max_tokens:
            return {"size": f"{rw}x{rh}", "tokens": tokens(rw, rh)}
    raise AssertionError("unreachable")
# endregion claude


# region gemini
def gemini_tile_tokens(w: int, h: int) -> dict[str, Any]:
    """Gemini's tile rule: 258 tokens per tile; small images are one tile."""
    if w <= 384 and h <= 384:
        return {"tiles": 1, "tokens": 258}
    unit = math.floor(min(w, h) / 1.5)
    tiles = math.ceil(w / unit) * math.ceil(h / unit)
    return {"tiles": tiles, "tokens": tiles * 258}
# endregion gemini


def pad(s: object, n: int) -> str:
    return str(s).ljust(n)


# region main
def main() -> None:
    print("== 1. Do the rules reproduce the providers' own worked examples?")
    o2 = openai_patch_tokens(2048, 2048)
    c1, c2, c3 = claude_tokens(1920, 1080, "standard"), claude_tokens(2000, 1500, "standard"), claude_tokens(3840, 2160, "high")
    checks = [
        ("OpenAI gpt-6-astra high 1024x1024", str(openai_patch_tokens(1024, 1024)["tokens"]), "1229"),
        ("OpenAI gpt-6-astra high 2048x2048", f"{o2['tokens']} at {o2['size']}", "3000 at 1600x1600"),
        ("OpenAI gpt-6-astra high 4096x512", str(openai_patch_tokens(4096, 512)["tokens"]), "2458"),
        ("Claude standard 1920x1080", f"{c1['tokens']} at {c1['size']}", "1560 at 1456x819"),
        ("Claude standard 2000x1500", f"{c2['tokens']} at {c2['size']}", "1564 at 1269x952"),
        ("Claude high-res 3840x2160", f"{c3['tokens']} at {c3['size']}", "4784 at 2576x1449"),
        ("Claude 1092x1092", str(claude_tokens(1092, 1092, "standard")["tokens"]), "1521"),
        ("Gemini 960x540 tiles", str(gemini_tile_tokens(960, 540)["tiles"]), "6"),
    ]
    for name, got, want in checks:
        print(f"{pad(name, 36)} {pad(got, 20)} documented {pad(want, 18)} {'ok' if got == want else 'MISMATCH'}")

    print("\n== 2. Kestrel's images, in input tokens per image")
    images = [
        ("A4 scan at 300 dpi", 2480, 3508),
        ("dashboard screenshot", 1920, 1080),
        ("whiteboard phone photo", 3024, 4032),
        ("avatar thumbnail", 256, 256),
    ]
    print(f"{pad('image', 24)}{pad('size', 11)}{pad('gpt-6-astra', 13)}{pad('gpt-4.1', 9)}"
          f"{pad('Claude std', 12)}{pad('Claude high', 13)}Gemini tiles")
    for name, w, h in images:
        print(pad(name, 24) + pad(f"{w}x{h}", 11) + pad(openai_patch_tokens(w, h)["tokens"], 13)
              + pad(openai_tile_tokens(w, h)["tokens"], 9) + pad(claude_tokens(w, h, "standard")["tokens"], 12)
              + pad(claude_tokens(w, h, "high")["tokens"], 13) + str(gemini_tile_tokens(w, h)["tokens"]))

    print("\n== 3. Bytes on the wire: base64 adds a third")
    for mb in (2.4, 7.9):
        encoded = math.ceil(mb * 1_000_000 / 3) * 4
        print(f"{mb} MB file -> {encoded / 1_000_000:.2f} MB as base64 "
              "(Claude API limit 10 MB base64, Gemini inline 20 MB per request)")

    print("\n== 4. A 12-minute incident screen recording on Gemini")
    seconds = 12 * 60
    for label, fps, per_frame in (("1 fps, default resolution", 1, 258), ("1 fps, low resolution", 1, 66),
                                  ("0.2 fps, default resolution", 0.2, 258)):
        tokens = round(seconds * fps * per_frame + seconds * 32)
        print(f"{pad(label, 30)} {round(seconds * fps)} frames  {tokens} tokens (frames + 32 audio tokens/s)")
# endregion main


if __name__ == "__main__":
    main()
