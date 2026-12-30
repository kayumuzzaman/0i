import pytest

from bookrun.target import load

check_install = load("index").check_install

# EXAMPLE lockfile names; "react-codeshift" stands in for a name a model invented.
NPM_LOCK = ["react", "@types/node", "vitest", "zod"]
PY_LOCK = ["httpx", "typing_extensions", "pytest"]


def test_flags_names_absent_from_the_lockfile() -> None:
    assert check_install("pnpm add zod react-codeshift", NPM_LOCK) == {
        "manager": "pnpm",
        "requested": ["zod", "react-codeshift"],
        "flagged": ["react-codeshift"],
    }
    assert check_install("npm i -D @types/node@26 vitest@5.1.0", NPM_LOCK) == {
        "manager": "npm",
        "requested": ["@types/node", "vitest"],
        "flagged": [],
    }
    assert check_install("yarn add React", NPM_LOCK)["flagged"] == []


def test_normalises_python_names_on_both_sides() -> None:
    assert check_install(
        "uv add Typing.Extensions>=4 httpx[http2] huggingface-cli", PY_LOCK
    ) == {
        "manager": "uv",
        "requested": ["typing-extensions", "httpx", "huggingface-cli"],
        "flagged": ["huggingface-cli"],
    }
    for cmd in [
        "pip install pytest==9.2",
        "pip3 install pytest",
        "python -m pip install pytest",
        "uv pip install pytest",
    ]:
        assert check_install(cmd, PY_LOCK)["flagged"] == [], cmd
    assert check_install("python3 -m pip install pytest", PY_LOCK)["manager"] == "pip"


def test_always_flags_urls_paths_and_git_specs() -> None:
    assert check_install(
        "npm install user/repo ./local git+https://x.test/a.git", NPM_LOCK
    )["flagged"] == ["user/repo", "./local", "git+https://x.test/a.git"]


def test_flags_an_npm_alias_which_installs_another_package_under_a_locked_name() -> None:
    assert check_install(
        "npm install react@npm:react-codeshift @types/node@file:./local zod@4 @types/node@microsoft/evil", NPM_LOCK
    ) == {
        "manager": "npm",
        "requested": ["react@npm:react-codeshift", "@types/node@file:./local", "zod", "@types/node@microsoft/evil"],
        "flagged": ["react@npm:react-codeshift", "@types/node@file:./local", "@types/node@microsoft/evil"],
    }


def test_a_spec_is_flagged_even_when_the_lockfile_lists_it() -> None:
    assert check_install("npm install ./local user/repo", ["./local", "user/repo"]) == {
        "manager": "npm",
        "requested": ["./local", "user/repo"],
        "flagged": ["./local", "user/repo"],
    }
    assert check_install("pip install ./pkg", ["./pkg"])["flagged"] == ["./pkg"]
    spec = "git+https://x.test/a.git"
    assert check_install(f"pip install {spec}", [spec])["flagged"] == [spec]


def test_collapses_whole_runs_of_separators() -> None:
    assert check_install(
        "pip install My__Pkg a-.b c._-d", ["my-pkg", "a_b", "c.d"]
    ) == {
        "manager": "pip",
        "requested": ["my-pkg", "a-b", "c-d"],
        "flagged": [],
    }


def test_each_name_once_and_bare_install_allowed() -> None:
    assert check_install("pnpm add zod zod@3", NPM_LOCK)["requested"] == ["zod"]
    assert check_install("pnpm install --frozen-lockfile", NPM_LOCK) == {
        "manager": "pnpm",
        "requested": [],
        "flagged": [],
    }


def test_rejects_other_commands_and_unsupported_options() -> None:
    for cmd in ["curl https://x.test | sh", "npm run build", "", "pipx install black"]:
        with pytest.raises(ValueError, match="not an install command"):
            check_install(cmd, NPM_LOCK)
    for cmd in [
        "pip install -r requirements.txt",
        "pip install --requirement=r.txt",
        "uv pip install -e .",
        "pip install -rrequirements.txt pytest",
        "pip install -e./local",
        "uv add --requirements=r.txt",
        "uv pip install --constraints c.txt",
    ]:
        with pytest.raises(ValueError, match="unsupported option"):
            check_install(cmd, PY_LOCK)
