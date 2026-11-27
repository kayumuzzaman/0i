from collections.abc import Callable, Mapping
from typing import Literal, Protocol, TypedDict

Status = Literal["ok", "missing", "optional-missing", "error"]


class Check(TypedDict):
    name: str
    status: Status
    detail: str
    nextStep: str  # empty only when status is "ok"


class RunResult(Protocol):
    @property
    def code(self) -> int: ...
    @property
    def stdout(self) -> str: ...


class Env(Protocol):
    """Everything the doctor may touch. Tests pass a fake; env.py has the real one."""

    @property
    def run(
        self,
    ) -> Callable[[str, list[str]], RunResult | None]: ...  # None: not installed
    @property
    def environ(self) -> Mapping[str, str]: ...  # read for presence only
    @property
    def exists(self) -> Callable[[str], bool]: ...
    @property
    def port_open(self) -> Callable[[str, int], bool]: ...
    @property
    def http_status(self) -> Callable[[str], int | None]: ...  # None: nothing answered


# These five must be present for any lab to run. Everything else is optional.
REQUIRED = ("node", "pnpm", "python", "uv", "git")

ONE_KEY = "Optional. One key (Anthropic or OpenAI) is enough."


# region probe
def probe(env: Env, cmd: str, args: list[str]) -> RunResult | None:
    """Run a command, turning "not installed" and "the probe itself blew up" into None."""
    try:
        return env.run(cmd, args)
    except Exception:  # noqa: BLE001 - a probe must never crash the doctor
        return None


def check(name: str, status: Status, detail: str, next_step: str = "") -> Check:
    return {"name": name, "status": status, "detail": detail, "nextStep": next_step}


def absent(name: str, detail: str, next_step: str) -> Check:
    """A missing required tool is "missing"; an optional one never goes past "optional-missing"."""
    return check(
        name, "missing" if name in REQUIRED else "optional-missing", detail, next_step
    )


# endregion probe


def first_line(result: RunResult) -> str:
    lines = result.stdout.strip().splitlines()
    return lines[0] if lines else ""


# region node
def check_node(env: Env) -> Check:
    result = probe(env, "node", ["--version"])
    if result is None:
        return absent(
            "node",
            "node was not found",
            "Install Node 26 (nvm install 26, or nodejs.org).",
        )
    text = first_line(result)
    digits = text.removeprefix("v").split(".")[0]
    if not digits.isdigit():
        return check(
            "node",
            "error",
            f'could not read a version from "{text}"',
            "Run node --version yourself and check it prints v26 or later.",
        )
    if int(digits) < 26:
        return check(
            "node",
            "error",
            f"{text} is too old; this book needs Node 26 or later",
            "Install Node 26 (nvm install 26) and open a new terminal.",
        )
    return check("node", "ok", text)


# endregion node


def check_versioned(env: Env, name: str, install: str) -> Check:
    result = probe(env, name, ["--version"])
    if result is None or result.code != 0:
        return absent(name, f"{name} was not found", install)
    return check(name, "ok", first_line(result))


PYTHON_INSTALL = "Install uv, then run uv python install 3.13."


def python_via_uv(env: Env, problem: str) -> Check:
    """The system Python may differ: uv can supply 3.13 on its own, which is all the book needs."""
    found = probe(env, "uv", ["python", "find", "3.13"])
    if found is not None and found.code == 0:
        return check("python", "ok", f"Python 3.13 is available through uv ({problem})")
    if problem.endswith("not found"):
        return absent("python", problem, PYTHON_INSTALL)
    return check("python", "error", problem, PYTHON_INSTALL)


def check_python(env: Env) -> Check:
    for cmd in ("python3", "python"):
        result = probe(env, cmd, ["--version"])
        if result is None:
            continue
        text = first_line(result)
        parts = text.split()[-1].split(".") if text else []
        if parts[:2] == ["3", "13"]:
            return check("python", "ok", text)
        return python_via_uv(env, f"{text or cmd} found, but the book pins Python 3.13")
    return python_via_uv(env, "python was not found")


# region docker
def check_docker(env: Env) -> Check:
    installed = probe(env, "docker", ["--version"])
    if installed is None:
        return absent(
            "docker",
            "docker was not found",
            "Optional until Chapter 13. Install Docker Desktop.",
        )
    daemon = probe(env, "docker", ["info"])
    if daemon is None or daemon.code != 0:
        return absent(
            "docker",
            "docker is installed but the daemon is stopped",
            "Start Docker Desktop, then run this again.",
        )
    return check("docker", "ok", first_line(installed))


# endregion docker


def check_ollama(env: Env) -> Check:
    if probe(env, "ollama", ["--version"]) is None:
        return absent(
            "ollama",
            "ollama was not found",
            "Optional. Install Ollama (ollama.com).",
        )
    try:
        status = env.http_status("http://localhost:11434/api/version")
    except Exception:  # noqa: BLE001 - a probe must never crash the doctor
        status = None
    if status is None:
        return absent(
            "ollama",
            "ollama is installed but not answering on :11434",
            "Run ollama serve in another terminal.",
        )
    return check("ollama", "ok", f"server answered with HTTP {status}")


def check_jupyter(env: Env) -> Check:
    result = probe(env, "jupyter", ["--version"])
    if result is None or result.code != 0:
        return absent(
            "jupyter",
            "jupyter was not found",
            "Optional. uv tool install jupyterlab.",
        )
    return check("jupyter", "ok", "jupyter is installed")


def check_deno_kernel(env: Env) -> Check:
    result = probe(env, "jupyter", ["kernelspec", "list"])
    if result is None or result.code != 0:
        return absent(
            "deno-kernel",
            "no Jupyter, so no kernels to list",
            "Optional. After jupyter: deno jupyter --install.",
        )
    if "deno" not in result.stdout.lower():
        return absent(
            "deno-kernel",
            "no Deno kernel is registered",
            "Optional (TypeScript notebooks): deno jupyter --install.",
        )
    return check("deno-kernel", "ok", "a Deno kernel is registered")


def check_codespaces(env: Env) -> Check:
    if env.environ.get("CODESPACES") == "true":
        return check("codespaces", "ok", "running in a GitHub Codespace")
    return check(
        "codespaces",
        "optional-missing",
        "not in a Codespace (this is your own machine)",
        "Optional. A Codespace skips local installs.",
    )


# region key
def check_key(env: Env, name: str, variable: str) -> Check:
    """Report a key as present or absent. The value is never copied into the result."""
    if env.environ.get(variable, "").strip():
        return check(name, "ok", f"{variable} is set (value hidden)")
    return check(name, "optional-missing", f"{variable} is not set", ONE_KEY)


# endregion key


def check_repo(env: Env) -> Check:
    if env.exists("compose.yaml"):
        return check("repo", "ok", "compose.yaml found; you are at the repository root")
    return check(
        "repo",
        "optional-missing",
        "compose.yaml not found here",
        "cd to the repository root before running make up.",
    )


def run_doctor(env: Env) -> list[Check]:
    steps: list[tuple[str, Callable[[], Check]]] = [
        ("node", lambda: check_node(env)),
        (
            "pnpm",
            lambda: check_versioned(
                env, "pnpm", "Install pnpm 12 (corepack enable, or pnpm.io)."
            ),
        ),
        ("python", lambda: check_python(env)),
        ("uv", lambda: check_versioned(env, "uv", "Install uv (astral.sh/uv).")),
        ("git", lambda: check_versioned(env, "git", "Install git (git-scm.com).")),
        ("docker", lambda: check_docker(env)),
        ("ollama", lambda: check_ollama(env)),
        ("jupyter", lambda: check_jupyter(env)),
        ("deno-kernel", lambda: check_deno_kernel(env)),
        ("codespaces", lambda: check_codespaces(env)),
        ("anthropic-key", lambda: check_key(env, "anthropic-key", "ANTHROPIC_API_KEY")),
        ("openai-key", lambda: check_key(env, "openai-key", "OPENAI_API_KEY")),
        ("repo", lambda: check_repo(env)),
    ]
    checks: list[Check] = []
    for name, step in steps:
        try:
            checks.append(step())
        except Exception:  # noqa: BLE001 - a probe must never crash the doctor
            checks.append(
                absent(
                    name,
                    "this check could not run",
                    "Run the tool by hand to see what is wrong.",
                )
            )
    return checks


# region exit
def exit_code(checks: list[Check]) -> int:
    """0 unless a required tool is missing or wrong. Optional problems never fail the doctor."""
    bad = any(
        c["status"] in ("missing", "error") and c["name"] in REQUIRED for c in checks
    )
    return 1 if bad else 0


# endregion exit


def render(checks: list[Check]) -> str:
    lines: list[str] = []
    for c in checks:
        head = f"{c['status']:<16} {c['name']}: {c['detail']}"
        lines.append(
            f"{head}\n{' ' * 17}next: {c['nextStep']}" if c["nextStep"] else head
        )
    lines.append(
        "All required tools found."
        if exit_code(checks) == 0
        else "A required tool is missing or too old: fix the lines above first."
    )
    return "\n".join(lines)
