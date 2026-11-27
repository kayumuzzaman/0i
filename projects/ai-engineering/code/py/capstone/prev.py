# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Load a reference capstone version by path so vN can extend vN-1 in Python.

``bookrun.target.load`` imports a target under a unique module name, so relative
imports between version folders are not available. This helper gives each version a
stable, absolute way to inherit the previous module's classes and functions.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

_VERSIONS = Path(__file__).resolve().parent


def load_version(version: int) -> ModuleType:
    if version not in range(8):
        raise ValueError(f"unknown capstone version {version}")
    path = _VERSIONS / f"v{version}" / "index.py"
    name = f"_lore_capstone_v{version}"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(name, None)
        raise
    return module
