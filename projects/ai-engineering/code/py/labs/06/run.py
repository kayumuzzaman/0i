import importlib.util
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
args = sys.argv[1:]
if len(args) > 1 or any(a != "--solution" for a in args):
    raise SystemExit("usage: run.py [--solution]")


def module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    loaded = importlib.util.module_from_spec(spec)
    sys.modules[name] = loaded
    spec.loader.exec_module(loaded)
    return loaded


recorded = module("lab06_recorded", HERE / "recorded.py")
target = module("lab06_target", HERE / ("solution" if args else "starter") / "index.py")

print(recorded.PROVENANCE)
ids = ["example-small", "example-medium", "example-large", "example-flaky"]
rows = target.compare(recorded.PROMPT, ids, recorded.recorded_call, recorded.PRICES)
cells = target.table(rows)
widths = [max(len(r[i]) for r in cells) for i in range(len(cells[0]))]
for row in cells:
    print(" | ".join(c.ljust(widths[i]) for i, c in enumerate(row)).rstrip())
