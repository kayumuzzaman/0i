"""The SDK versions the book states must match the versions the code actually pins.

The Ch 7 fact ``ch7-sdk-packages`` quotes the exact npm and PyPI versions the lab
pins. The page renders the fact, so if the pins move and the fact does not, the
book tells the reader to install a version the code does not use -- and every
other check passes, because the page and the fact are stale together.

This test compares the fact's text against the two lockfiles and the manifests.
"""

import json
import re

from conftest import REPO

FACT_ID = "ch7-sdk-packages"

# package -> the manifest or lockfile that declares its version
TS_MANIFEST = REPO / "code" / "ts" / "package.json"
TS_LOCK = REPO / "code" / "ts" / "pnpm-lock.yaml"
PY_MANIFEST = REPO / "code" / "py" / "pyproject.toml"


def _fact() -> dict:
    facts = json.loads((REPO / "data" / "facts.json").read_text(encoding="utf-8"))
    return facts[FACT_ID]


def _ts_pins() -> dict[str, str]:
    """The npm versions the TypeScript track pins."""
    manifest = json.loads(TS_MANIFEST.read_text(encoding="utf-8"))
    pins = {
        name: version
        for name, version in {
            **manifest.get("dependencies", {}),
            **manifest.get("devDependencies", {}),
        }.items()
    }
    lock = TS_LOCK.read_text(encoding="utf-8")
    for name, version in pins.items():
        # The lockfile must resolve to the same version the manifest declares.
        # A scoped name is quoted in the lockfile; an unscoped one is not. Either
        # way the key ends at the version, optionally followed by peer suffixes.
        assert re.search(
            rf"^\s+'?{re.escape(name)}@{re.escape(version)}(?:\(|\s|:|')",
            lock,
            re.M,
        ), f"{name}@{version} is not the version the pnpm lockfile resolves"
    return pins


def _py_pins() -> dict[str, str]:
    """The PyPI versions the Python track pins."""
    text = PY_MANIFEST.read_text(encoding="utf-8")
    pins = dict(re.findall(r'"([A-Za-z0-9._-]+)==([^"]+)"', text))
    return pins


def test_fact_quotes_the_npm_versions_the_code_pins():
    value = _fact()["value"]
    pins = _ts_pins()
    for name in ("@anthropic-ai/sdk", "openai", "@google/genai", "@langchain/core"):
        assert f"{name} {pins[name]}" in value, (
            f"the fact does not quote {name} {pins[name]}, the version the code pins"
        )


def test_fact_quotes_the_pypi_versions_the_code_pins():
    value = _fact()["value"]
    pins = _py_pins()
    for name in ("anthropic", "openai", "google-genai", "langchain-core"):
        assert f"{name} {pins[name]}" in value, (
            f"the fact does not quote {name} {pins[name]}, the version the code pins"
        )


def test_the_fact_names_no_version_the_code_does_not_pin():
    """A version in the fact that the manifests no longer declare is drift."""
    value = _fact()["value"]
    ts_pins = set(_ts_pins().values())
    py_pins = set(_py_pins().values())
    for name, version in re.findall(r"([A-Za-z0-9@/._-]+)\s(\d+\.\d+\.\d+)", value):
        if name in {"npm", "PyPI"}:  # prose words, not packages
            continue
        if name.startswith("@") or "/" in name:
            assert version in ts_pins, f"the fact quotes {name} {version}, not pinned"
        else:
            assert version in py_pins or version in ts_pins, (
                f"the fact quotes {name} {version}, which no manifest pins"
            )


def test_the_fact_carries_a_source_and_a_check_date():
    fact = _fact()
    assert fact["source"].startswith("https://")
    assert fact["checked"]
