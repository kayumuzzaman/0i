from collections.abc import Iterable
from typing import Literal, TypedDict

Manager = Literal["npm", "pnpm", "yarn", "pip", "uv"]


class InstallCheck(TypedDict):
    manager: Manager
    requested: list[str]
    flagged: list[str]


def check_install(command: str, locked: Iterable[str]) -> InstallCheck:
    """Catch slopsquatting before it installs: flag every package an install
    command names that is not already in the lockfile.

    Rules (the tests check exactly these):
    - Recognised commands, matched on whitespace-separated words from the start:
      `npm install|i|add`, `pnpm add|install|i`, `yarn add` (manager as named),
      `pip install`, `pip3 install`, `python -m pip install`,
      `python3 -m pip install` (manager "pip"), and `uv add`, `uv pip install`
      (manager "uv"). Anything else raises ValueError whose message contains
      "not an install command".
    - `-r`, `--requirement`, `-e`, `--editable`, `-c` and `--constraint` (also in
      `--name=value` form, and in uv's spelling `--requirements` and
      `--constraints`) raise ValueError whose message contains "unsupported
      option". So do `-r`, `-e` and `-c` with the value attached for pip and uv
      (`-rrequirements.txt`). Every other word starting with `-` is skipped.
    - Names: for npm, pnpm and yarn, drop a version after the name's `@`
      (`@scope/name@1` gives `@scope/name`) and lowercase. For pip and uv, cut
      at the first `[ = < > ! ~ ; @`, lowercase, and turn runs of `-`, `_` and
      `.` into one `-` (so `Typing_Extensions` is `typing-extensions`).
      Lockfile names are normalised the same way.
    - A URL (contains `://`), a path (starts with `.`, `/` or `~`), a `git+`,
      `file:` or `github:` spec, or for npm-style managers an unscoped name
      containing `/` or any word containing `:` (the alias `react@npm:other`
      installs `other`) is kept exactly as written and always flagged. So is a
      second `/` after a scope (`@types/node@owner/repo` installs from GitHub).
    - requested lists each name once, in command order; flagged is the subset
      not in the lockfile, in the same order. A bare `pnpm install` requests
      nothing: it installs only what the lockfile already pins.
    """
    raise NotImplementedError("TODO: implement check_install")
