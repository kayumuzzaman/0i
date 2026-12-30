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
VALUE_OPTIONS = {
    "-r",
    "--requirement",
    "--requirements",
    "-e",
    "--editable",
    "-c",
    "--constraint",
    "--constraints",
}


def _is_python(manager: Manager) -> bool:
    return manager in ("pip", "uv")


def _is_spec(word: str, manager: Manager) -> bool:
    return (
        "://" in word
        or re.match(r"^(?:\.|/|~|git\+|file:|github:)", word) is not None
        # An npm version never holds a ":" or a "/", so react@npm:other is not "react".
        # The only "/" in a name is the one after a scope.
        or (
            not _is_python(manager)
            and (":" in word or "/" in re.sub(r"^@[^/]*/", "", word))
        )
    )


def _is_value_option(word: str, manager: Manager) -> bool:
    """True for an option whose value this check would have to read as well."""
    return (
        word in VALUE_OPTIONS
        or re.match(r"^--(?:requirements?|editable|constraints?)=", word) is not None
        # pip and uv also take the value with no space: -rrequirements.txt
        or (_is_python(manager) and re.match(r"^-[rec].", word) is not None)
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
        if _is_value_option(word, manager):
            raise ValueError(f"unsupported option: {word}")
        if word.startswith("-"):
            continue
        name = package_name(word, manager)
        if name not in requested:
            requested.append(name)
    flagged = [n for n in requested if _is_spec(n, manager) or n not in known]
    return {"manager": manager, "requested": requested, "flagged": flagged}
