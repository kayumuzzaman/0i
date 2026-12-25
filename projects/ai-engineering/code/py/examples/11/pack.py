"""Chapter 11's first example: pack a context window, and say what did not fit.

Run it with ``uv run python examples/11/pack.py``. The output is recorded in
``pack.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import importlib.util
import sys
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
packContext = lab.packContext

# region sources
#: EXAMPLE sources: a small support desk with three kinds of context.
SOURCES: list[dict[str, object]] = [
    {
        "id": "question",
        "origin": "user",
        "text": "When does the cache fix ship?",
        "priority": 100,
        "required": True,
    },
    {
        "id": "profile",
        "origin": "profile",
        "text": "The user's name is Sam.",
        "priority": 10,
    },
    {
        "id": "history",
        "origin": "history",
        "text": "Sam asked about the deployment last week.",
        "priority": 5,
    },
    {
        "id": "doc",
        "origin": "retrieval",
        "text": "Release notes: the cache fix ships on Friday.",
        "priority": 1,
    },
]
# endregion sources

# region pack
# The system section is 31 tokens, so a budget of 60 leaves room for the
# question (8 tokens) and two sources.
for budget in (100, 60, 45):
    result = packContext(SOURCES, budget)
    print(f"budget {budget}: {result['tokens']} tokens used")
    for item in result["packed"]:
        print(
            f"  kept   {item['id']:<9} {item['tokens']:>2} tokens  {item['origin']}"
        )
    for item in result["dropped"]:
        print(
            f"  dropped {item['id']:<9} {item['tokens']:>2} tokens  {item['reason']}"
        )
# endregion pack
