import re
from collections.abc import Iterable
from typing import Literal, TypedDict

Manager = Literal["npm", "pnpm", "yarn", "pip", "uv"]


class InstallCheck(TypedDict):
    manager: Manager
    requested: list[str]
    flagged: list[str]


FORMS: list[tuple[list[str], Manager]] = [
    (["npm", "install"], "npm"),
    (["npm", "i"], "npm"),
    (["npm", "add"], "npm"),
    (["pnpm", "add"], "pnpm"),
    (["pnpm", "install"], "pnpm"),
    (["pnpm", "i"], "pnpm"),
    (["yarn", "add"], "yarn"),
    (["pip", "install"], "pip"),
    (["pip3", "install"], "pip"),
    (["python", "-m", "pip", "install"], "pip"),
    (["python3", "-m", "pip", "install"], "pip"),
    (["uv", "pip", "install"], "uv"),
    (["uv", "add"], "uv"),
]
VALUE_OPTIONS = {"-r", "--requirement", "-e", "--editable", "-c", "--constraint"}


def _is_python(manager: Manager) -> bool:
    return manager in ("pip", "uv")


def _is_spec(word: str, manager: Manager) -> bool:
    return (
        "://" in word
        or re.match(r"^(?:\.|/|~|git\+|file:|github:)", word) is not None
        or (not _is_python(manager) and not word.startswith("@") and "/" in word)
    )


def package_name(word: str, manager: Manager) -> str:
    """The package name in an install argument, normalised for comparison."""
    if _is_spec(word, manager):
        return word
    if _is_python(manager):
        return re.sub(r"[-_.]+", "-", re.split(r"[\[=<>!~;@\s]", word)[0].lower())
    at = word.find("@", 1 if word.startswith("@") else 0)
    return (word if at < 0 else word[:at]).lower()


def check_install(command: str, locked: Iterable[str]) -> InstallCheck:
    """Catch slopsquatting before it installs: flag every package an install
    command names that is not already in the lockfile. The starter's docstring
    lists the rules."""
    words = command.split()
    form = next(
        (f for f in FORMS if words[: len(f[0])] == f[0]),
        None,
    )
    if form is None:
        raise ValueError(f"not an install command: {command}")
    prefix, manager = form
    known = {package_name(n, manager) for n in locked}
    requested: list[str] = []
    for word in words[len(prefix):]:
        if word in VALUE_OPTIONS or re.match(r"^--(?:requirement|editable|constraint)=", word):
            raise ValueError(f"unsupported option: {word}")
        if word.startswith("-"):
            continue
        name = package_name(word, manager)
        if name not in requested:
            requested.append(name)
    flagged = [n for n in requested if _is_spec(n, manager) or n not in known]
    return {"manager": manager, "requested": requested, "flagged": flagged}
