"""Lab 11's recorded session: two sessions over one memory file, a forget, and
a look at what the packer put in the window. Offline by default.

Run it with ``uv run python labs/11/run.py --solution`` from ``code/py``. With
``LIVE=1`` the assistant's replies in session 2 and after the forget come from
a local model (``shared.live``) that sees only the remembered facts the store
recalled for that turn; the memory, the recall and the packing are unchanged.
"""

from __future__ import annotations

import importlib.util
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path
from types import ModuleType

HERE = Path(__file__).resolve().parent
#: ``code/py`` itself, so ``shared.prompts.builder`` imports by name.
PY_ROOT = HERE.parents[1]
if str(PY_ROOT) not in sys.path:
    sys.path.insert(0, str(PY_ROOT))


def load_module(name: str, path: Path) -> ModuleType:
    """Load a module from a file path, under a unique name."""
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


chat = load_module("_lab11_chat", HERE / "chat.py")
AFTER_FORGET = chat.AFTER_FORGET
FIRST_SESSION = chat.FIRST_SESSION
FIXED_DATE = chat.FIXED_DATE
FORGET_REQUEST = chat.FORGET_REQUEST
PROVENANCE = chat.PROVENANCE
SECOND_DATE = chat.SECOND_DATE
SECOND_SESSION = chat.SECOND_SESSION


def load_target(solution: bool) -> ModuleType:
    """Load the starter or the solution module from this lab's folder."""
    folder = HERE / ("solution" if solution else "starter")
    return load_module(f"_lab11_{folder.name}", folder / "index.py")


def sources_for(question: str, facts: list[dict[str, str]]) -> list[dict[str, object]]:
    """The sources one turn of the chat would put in the window."""
    sources: list[dict[str, object]] = [
        {
            "id": "question",
            "origin": "user",
            "text": question,
            "priority": 100,
            "required": True,
        }
    ]
    for fact in facts:
        sources.append(
            {
                "id": fact["id"],
                "origin": "memory",
                "text": fact["text"],
                "priority": 10,
            }
        )
    return sources


def reply_for(said: str, recorded: str, memories: list[dict[str, str]]) -> str:
    """The recorded reply, or with ``LIVE=1`` a local model's, given only the recalled facts."""
    from shared.live import chat_text, live_provider

    live = live_provider()
    if live is None:
        return recorded
    facts = "\n".join(f"- {m['text']}" for m in memories) or "(nothing remembered)"
    system = (
        "You are a chat assistant with a memory. Answer in one sentence, using only "
        f"these remembered facts about the user:\n{facts}"
    )
    return chat_text(live, said, system).strip()


def main(argv: list[str]) -> int:
    if any(arg != "--solution" for arg in argv) or len(argv) > 1:
        print("usage: run.py [--solution]", file=sys.stderr)
        return 2
    target = load_target("--solution" in argv)
    MemoryStore = target.MemoryStore
    packContext = target.packContext

    def clock(date: str) -> Callable[[], str]:
        """A clock that always returns the same date."""

        return lambda: date

    print(PROVENANCE)
    print()

    # A scratch folder, so the run leaves nothing behind in the repository.
    with tempfile.TemporaryDirectory(prefix="lab11-") as folder:
        path = str(Path(folder) / "memory.json")

        # Session one: the user tells the assistant three things.
        first = MemoryStore({"path": path, "now": clock(FIXED_DATE)})
        print("session 1 (2026-11-21): three facts remembered")
        for fact in FIRST_SESSION:
            memory = first.remember("sam", fact["text"], fact["kind"])
            print(f"  {memory['id']}  {memory['kind']:<11} {memory['text']}")
        print()

        # Session two: a new store over the same file. The facts are still there.
        second = MemoryStore({"path": path, "now": clock(SECOND_DATE)})
        print("session 2 (2026-11-23): a new store over the same file")
        remembered = ", ".join(m["id"] for m in second.list("sam")) or "(none)"
        print(f"  remembered: {remembered}")
        print()

        for turn in SECOND_SESSION:
            recalled = second.recall("sam", turn["query"])
            print(f"you: {turn['said']}")
            print(f"assistant: {reply_for(turn['said'], turn['reply'], recalled['memories'])}")
            packed = packContext(sources_for(turn["said"], recalled["memories"]), 200)
            packed_ids = ", ".join(p["id"] for p in packed["packed"]) or "(nothing)"
            dropped = ", ".join(f"{d['id']}:{d['reason']}" for d in packed["dropped"])
            print(
                f"  window: {packed['tokens']} tokens  packed {packed_ids}"
                f"  dropped {dropped or '(nothing)'}"
            )
        print()

        # The forget.
        print(f"you: {FORGET_REQUEST['said']}")
        target_memory = second.recall("sam", FORGET_REQUEST["query"])["memories"]
        if target_memory:
            memory = target_memory[0]
            removed = second.forget("sam", memory["id"])
            # Lowercase, so the two languages print the same line.
            print(f"  forgot {memory['id']}: {'true' if removed else 'false'}")
        print(f"assistant: {FORGET_REQUEST['reply']}")
        print()

        for turn in AFTER_FORGET:
            recalled = second.recall("sam", turn["query"])
            print(f"you: {turn['said']}")
            print(f"assistant: {reply_for(turn['said'], turn['reply'], recalled['memories'])}")
            in_hand = ", ".join(m["id"] for m in recalled["memories"]) or "(none)"
            print(f"  memories in hand: {in_hand}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
