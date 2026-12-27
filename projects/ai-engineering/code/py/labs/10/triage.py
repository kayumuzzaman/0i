"""Lab 10: a ticket classifier with structured output, a versioned prompt and a
measured score.

    uv run python labs/10/triage.py               # your starter, offline
    uv run python labs/10/triage.py --solution    # the reference code, offline
    LIVE=1 uv run python labs/10/triage.py --solution   # a local model classifies

By default everything runs offline from the recorded replies in
``assets/data/chapter10-tickets.js``: no network call, no API key and no
provider. With ``LIVE=1`` each ticket goes to a local model with the lab's
prompt instead (``shared.live``; see Run the code), and the score is that
model's.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path
from typing import Any

args = sys.argv[1:]
use_solution = "--solution" in args
rest = [a for a in args if a != "--solution"]
if rest:
    raise SystemExit("usage: triage.py [--solution]")

# starter/ or solution/ goes first on the path so its modules find their own
# prompt.py and metrics.py.
sys.path.insert(0, str(Path(__file__).resolve().parent / ("solution" if use_solution else "starter")))
# code/py goes on the path too, so the shared layer imports by name when the
# lab is run directly instead of through pytest.
sys.path.insert(1, str(Path(__file__).resolve().parents[2]))
# Only the selected folder is imported: the starter's modules are unfinished,
# and importing them would break the run that is not using them.
lib: Any = importlib.import_module("evaluate")

built = lib.run_lab()
prompt = built["prompt"]
report = built["report"]

print(lib.RECORDINGS)
print()
print("Prompt")
print("------")
print(prompt["text"])
print()
print(
    f"Tokens: {prompt['tokens']} (estimated) · sections: "
    + ", ".join(f"{s['name']} {s['tokens']}" for s in prompt["sections"])
)
print(
    f"Cost at ${lib.PRICE_PER_MILLION_TOKENS:.2f} per million input tokens: "
    f"${prompt['estimatedCost']:.6f}"
)
print()
print("Measured on the recorded tickets")
print("--------------------------------")
print(f"Tickets: {report['total']}")
print(f"Accuracy: {report['accuracy']:.4f}")
print(f"Precision (bug): {report['precision']:.4f}")
print(f"Recall (bug): {report['recall']:.4f}")
print(f"F1 (bug): {report['f1']:.4f}")
print()
print("Confusion matrix (rows are the true labels)")
matrix = report["matrix"]
classes = matrix["classes"]
print("\t".join(["actual \\ predicted", *classes]))
for index, row in enumerate(matrix["counts"]):
    print("\t".join([classes[index], *[str(cell) for cell in row]]))
print()
print("Prompt versions")
for version in built["versions"]:
    print(f"{version['id']} v{version['version']} {version['hash']}")
