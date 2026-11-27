# pyright: reportMissingImports=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false
"""Project C's "Run it" command as a standalone, offline file.

The region below is the code shown in projects/c-docs-qa.html.
"""

import sys as _sys
from pathlib import Path as _Path

_sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))

# Keep the project modules isolated: two "Run it" snippets use the same
# bare module names (provider, dataset, service) in one test process.
for _name in ("provider", "dataset", "documents", "service", "triage"):
    _sys.modules.pop(_name, None)

# region evaluate
import sys

sys.path.insert(0, "projects/c-docs-qa/solution")
from documents import load_questions, load_users
from provider import RecordedProvider
from service import DocsQaService

users = load_users()
reader = next(u for u in users if u["id"] == "kestrel-platform-reader")
questions = load_questions()
question = next(q for q in questions if q["id"] == "KES-QUESTION-001")

service = DocsQaService(RecordedProvider())
result = service.answer(question["text"], reader)
print(result["answer"])
print([(c["documentId"], c["chunkId"]) for c in result["citations"]])
print(service.recommend("KES-DOC-001", reader, 3))
# endregion evaluate
