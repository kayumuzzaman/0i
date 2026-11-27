import hashlib
import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType


def load(module: str) -> ModuleType:
    """Import `<module>.py` from the folder `uv run ex` / `uv run lab` selected (starter or solution).

    The module is registered in `sys.modules` under a name unique to its file (so dataclasses
    and postponed annotations work and two targets never collide), and the folder is first on
    `sys.path` while it loads so sibling modules import.
    """
    target = os.environ.get("BOOK_TARGET")
    if not target:
        raise RuntimeError(
            "BOOK_TARGET is not set: run this through uv run ex or uv run lab"
        )
    folder = Path(target).resolve()
    path = folder / f"{module}.py"
    digest = hashlib.sha1(str(path).encode()).hexdigest()[:10]
    name = f"_bookrun_{digest}_{module}"
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {path}")
    loaded = importlib.util.module_from_spec(spec)
    before = set(sys.modules)
    saved_path = list(sys.path)
    sys.path.insert(0, str(folder))
    sys.modules[name] = loaded
    try:
        spec.loader.exec_module(loaded)
    except BaseException:
        for key in set(sys.modules) - before:
            sys.modules.pop(key, None)
        raise
    finally:
        sys.path[:] = saved_path
    # Drop sibling modules imported by bare name so another target's `helpers` cannot collide;
    # the loaded module keeps its own references to them.
    for key in set(sys.modules) - before - {name}:
        origin = getattr(sys.modules[key], "__file__", None)
        if origin and Path(origin).resolve().is_relative_to(folder):
            del sys.modules[key]
    return loaded
