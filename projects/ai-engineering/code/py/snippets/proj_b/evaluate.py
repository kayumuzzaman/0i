# pyright: reportMissingImports=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false
"""Project B's "Run it" command as a standalone, offline file.

The solution modules are loaded from the book's own project directory; no key
and no network are needed. The region below is the code shown in the page.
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

sys.path.insert(0, "projects/b-triage/solution")
from dataset import held_out_slice, load_tickets
from provider import RecordedProvider
from triage import TriageService

service = TriageService(RecordedProvider())
report = service.evaluate(held_out_slice(load_tickets()))
print(report["perCategory"])
print("accuracy", report["accuracy"], "macro F1", report["macroF1"])
# endregion evaluate
