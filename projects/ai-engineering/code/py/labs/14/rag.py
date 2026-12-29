"""Lab 14: a RAG pipeline, end to end.

    uv run python labs/14/rag.py               # your starter, offline
    uv run python labs/14/rag.py --solution    # the reference code, offline
    LIVE=1 uv run python labs/14/rag.py --solution   # the answer from a local model

By default everything runs offline from the recorded replies in
``assets/data/chapter14-generation.js``: no network call, no API key and no
provider. With ``LIVE=1`` the reference service sends the same prompt to a
local model instead (``shared.live``; see Run the code). Retrieval, citations
and metrics are the same either way.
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
    raise SystemExit("usage: rag.py [--solution]")

# starter/ or solution/ goes first on the path so its modules find their own
# retrieval.py.
sys.path.insert(0, str(Path(__file__).resolve().parent / ("solution" if use_solution else "starter")))
# code/py goes on the path too, so the shared layer imports by name when the
# lab is run directly instead of through pytest.
sys.path.insert(1, str(Path(__file__).resolve().parents[2]))
# Only the selected folder is imported: the starter's modules are unfinished,
# and importing them would break the run that is not using them.
lib: Any = importlib.import_module("service")

rag = lib.RagService()
reply = lib.REPLIES[0]

# The recorded question belongs to the Kestrel platform reader. A service must
# be told who is asking; a tenantless request is denied.
reader = {"tenantId": "kestrel-platform", "groups": ["engineering", "support"]}

print(lib.PROVENANCE)
print()
print("Question")
print("--------")
print(reply["question"])
print()
print("Retrieved")
print("---------")
answer = rag.answer(reply["question"], reader)
for result in answer["retrieved"]:
    print(f"{result['id']}\t{result['score']:.6f}")
print()
print("Answer")
print("------")
print(answer["answer"])
print()
print("Citations")
print("---------")
for citation in answer["citations"]:
    print(f"{citation['chunkId']}\t{citation['text'][:70]}")
print()
print("Measured on the held-out test split")
print("-----------------------------------")
measured = lib.measureRetrieval(3)
per_question = measured["perQuestion"]
print(f"Questions: {len(per_question)}")
for row in per_question:
    recall = row["hits"] / len(row["relevantDocIds"])
    print(
        f"{row['id']}\trecall {recall:.4f}\trr {row['reciprocalRank']:.4f}"
        f"\t{', '.join(row['ranked'])}"
    )
print()
metrics = measured["metrics"]
print(f"Recall@3: {metrics['recallAtK']:.4f}")
print(f"MRR: {metrics['meanReciprocalRank']:.4f}")
print(f"nDCG: {metrics['ndcg']:.4f}")
