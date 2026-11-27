import importlib.util
import sys
from pathlib import Path

LAB = Path(__file__).resolve().parent
sys.path.insert(0, str(LAB))
from repo import repo_from_dir

args = sys.argv[1:]
if len(args) > 1 or any(a != "--solution" for a in args):
    raise SystemExit("usage: run.py [--solution]")
folder = "solution" if args else "starter"
spec = importlib.util.spec_from_file_location("chapter03_index", LAB / folder / "index.py")
assert spec and spec.loader
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

# region report
for label, root in (("before", LAB / "fixture" / "before"), ("after", LAB / folder / "repo")):
    result = module.score_readiness(repo_from_dir(root))
    print(f"{label}: {result['score']}/100")
    for item in result["items"]:
        mark = "[x]" if item["passed"] else "[ ]"
        print(f"  {mark} {item['id']:<26} {item['weight']:>2}")
# endregion report
