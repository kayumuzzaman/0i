"""Chapter 26: the speaking half of a voice turn.

    python examples/26/speaking.py

Part 1 cuts a model's streamed text into chunks a TTS engine can start on
before the reply is finished. Part 2 handles a barge-in: the caller talks over
the agent, playback stops, and the conversation history is cut to what the
caller actually heard. The word timings stand in for the alignment a TTS engine
returns (EXAMPLE: 60 ms plus 45 ms per letter, plus a pause at punctuation); no
audio is synthesised and no provider is called.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any


# region chunker
def chunk_for_speech(deltas: list[str], first_min_words: int = 4, later_min_words: int = 8) -> list[str]:
    """Flush a chunk at the end of a sentence, or at a comma once the chunk has
    enough words to be worth speaking. The first chunk is what the caller waits
    for, so it may be short; later ones can be longer."""
    chunks: list[str] = []
    buffer = ""
    for delta in deltas:
        buffer += delta
        while True:
            minimum = first_min_words if not chunks else later_min_words
            cut = -1
            for m in re.finditer(r"[.!?](\s|$)|,\s", buffer):
                head = buffer[:m.start() + 1]
                if m.group(0)[0] in ".!?" or len(head.split()) >= minimum:
                    cut = m.start() + 1
                    break
            if cut < 0:
                break
            chunks.append(buffer[:cut].strip())
            buffer = buffer[cut:]
    if buffer.strip():
        chunks.append(buffer.strip())
    return chunks
# endregion chunker


# region barge-in
@dataclass
class Word:
    text: str
    start_ms: int
    end_ms: int


def align(text: str) -> list[Word]:
    """EXAMPLE alignment: what a TTS engine's word timestamps look like."""
    words: list[Word] = []
    t = 0
    for w in text.split(" "):
        ms = 60 + 45 * len(re.sub(r"[^A-Za-z0-9]", "", w))
        words.append(Word(w, t, t + ms))
        t += ms + (250 if re.search(r"[.,]$", w) else 40)
    return words


def truncate_at(words: list[Word], heard_ms: int) -> dict[str, Any]:
    """The caller started speaking at `heard_ms` into playback. Keep the words
    that finished playing; the rest was generated and sent but never heard."""
    heard = [w for w in words if w.end_ms <= heard_ms]
    return {
        "heard_text": " ".join(w.text for w in heard),
        "unheard_words": len(words) - len(heard),
        # The Realtime API's client events for this moment, over a WebSocket.
        "events": [
            {"type": "response.cancel"},
            {"type": "conversation.item.truncate", "item_id": "item_reply_7", "content_index": 0,
             "audio_end_ms": heard_ms},
        ],
    }
# endregion barge-in


# region main
def main() -> None:
    print("== 1. streaming text into speakable chunks")
    reply = ("Your refund for invoice KS-2026-0412 is approved. It goes back to the card ending 4417, "
             "and you will see it within five working days. If it has not arrived by the twelfth, "
             "reply to this message and I will open a ticket.")
    # The model streams a few characters at a time; cut the reply the same way.
    deltas = [reply[i:i + 7] for i in range(0, len(reply), 7)]
    print(f"{len(deltas)} text deltas from the model")
    chunks = chunk_for_speech(deltas)
    for i, c in enumerate(chunks):
        print(f"  chunk {i + 1} ({len(c.split(' '))} words): {c}")
    first_chunk_end = reply.index(chunks[0]) + len(chunks[0])
    print(f"TTS can start after {math.ceil(first_chunk_end / 7)} of {len(deltas)} deltas instead of all of them")

    print("\n== 2. barge-in: the caller interrupts")
    words = align(reply)
    total = words[-1].end_ms
    print(f"reply audio is {total} ms; the server sent all of it within the first second")
    interrupted_at = 4200
    cut = truncate_at(words, interrupted_at)
    print(f"caller speech started at {interrupted_at} ms; stop playback, clear the buffer")
    print(f"heard: \"{cut['heard_text']}\"")
    print(f"never heard: {cut['unheard_words']} of {len(words)} words")
    for e in cut["events"]:
        print(f"send {json.dumps(e, separators=(',', ':'))}")
    print("history without the truncate says the caller heard the refund date and the ticket offer;")
    print("history with it ends where the caller stopped listening.")
# endregion main


if __name__ == "__main__":
    main()
