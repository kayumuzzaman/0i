"""A repository as the readiness scorer sees it: file paths plus a reader."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class FileRepo:
    """POSIX relative paths (sorted) and their UTF-8 text."""

    contents: Mapping[str, str]
    files: list[str] = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "files", sorted(self.contents))

    def read(self, path: str) -> str | None:
        return self.contents.get(path)


def repo_from_files(contents: Mapping[str, str]) -> FileRepo:
    """An in-memory repository, for tests."""
    return FileRepo(dict(contents))


def repo_from_dir(root: Path) -> FileRepo:
    """Every regular file under `root`, hidden folders included."""
    return FileRepo(
        {
            path.relative_to(root).as_posix(): path.read_text(encoding="utf-8")
            for path in root.rglob("*")
            if path.is_file()
        }
    )
