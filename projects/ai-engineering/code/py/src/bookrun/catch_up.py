# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""``uv run capstone-catch-up N``: copy reference version N into capstone/mine."""

from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

PY_ROOT = Path(__file__).resolve().parents[2]


class CatchUpError(Exception):
    pass


def catch_up(version: str, root: Path = PY_ROOT) -> Path:
    if not re.fullmatch(r"[1-7]", version):
        raise CatchUpError("usage: uv run capstone-catch-up 1..7")
    source = (root.resolve() / "capstone" / f"v{version}").resolve(strict=True)
    target = (root.resolve() / "capstone" / "mine").resolve()
    if not source.is_relative_to(root.resolve()):
        raise CatchUpError("reference version escapes code/py")
    target.mkdir(parents=True, exist_ok=True)
    names = {p.name for p in source.iterdir() if not p.name.startswith(".")}
    for old in target.iterdir():
        if old.name not in names:
            if old.is_dir():
                shutil.rmtree(old)
            else:
                old.unlink()
    for name in sorted(names):
        src = source / name
        dst = target / name
        if dst.is_dir():
            shutil.rmtree(dst)
        elif dst.exists() or dst.is_symlink():
            dst.unlink()
        if src.is_dir():
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
    return target


def catch_up_main() -> None:
    try:
        target = catch_up(sys.argv[1] if len(sys.argv) > 1 else "")
    except (CatchUpError, OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(2)
    print(f"Copied capstone v{sys.argv[1]} into {target}")
