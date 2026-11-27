"""Chapter 11's second example: a memory store that remembers across sessions
and forgets on request.

Run it with ``uv run python examples/11/memory.py``. The output is recorded in
``memory.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import importlib.util
import sys
import tempfile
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


lab = load_module("_example11_lab", PY_ROOT / "labs" / "11" / "solution" / "index.py")
MemoryStore = lab.MemoryStore

with tempfile.TemporaryDirectory(prefix="ch11-example-") as folder:
    path = str(Path(folder) / "memory.json")

    # region sessions
    # Session one: three facts, learned in order.
    first = MemoryStore({"path": path, "now": lambda: "2026-11-21"})
    first.remember("sam", "Prefers dark mode.", "semantic")
    first.remember("sam", "Deploys on Fridays.", "procedural")
    first.remember("sam", "Shipped the cache fix last week.", "episodic")
    print("session 1 remembered 3 facts")

    # Session two: a new store over the same file. The facts are still there.
    second = MemoryStore({"path": path, "now": lambda: "2026-11-23"})
    print(f"session 2 sees {len(second.list('sam'))} facts")

    # A query brings back only the facts that match.
    deploy = second.recall("sam", "deploys")
    print(
        "recall \"deploys\" -> "
        + " | ".join(m["text"] for m in deploy["memories"])
    )

    # An empty query brings back everything for that user.
    all_facts = second.recall("sam", "")
    print(f"recall \"\" -> {len(all_facts['memories'])} facts, newest first:")
    for memory in all_facts["memories"]:
        print(
            f"  {memory['id']}  {memory['createdAt']}  "
            f"{memory['kind']}  {memory['text']}"
        )

    # Forgetting really removes the fact, from the list and from the file.
    target = deploy["memories"][0] if deploy["memories"] else None
    if target:
        removed = second.forget("sam", target["id"])
        print(f"forget {target['id']} -> {'true' if removed else 'false'}")
        removed = second.forget("sam", target["id"])
        print(f"forget {target['id']} again -> {'true' if removed else 'false'}")
    print(f"session 2 now sees {len(second.list('sam'))} facts")
    print(
        f"recall \"deploys\" -> "
        f"{len(second.recall('sam', 'deploys')['memories'])} facts"
    )
    # endregion sessions
