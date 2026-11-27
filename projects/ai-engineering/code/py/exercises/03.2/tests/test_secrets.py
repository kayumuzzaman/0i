import json

from bookrun.target import load

find_secrets = load("index").find_secrets

# EXAMPLE values: made up for the test, never real credentials.
KEY = "sk-proj-" + "A1b2C3d4E5" * 3
TOKEN = "ghp_" + "Z9y8X7w6V5" * 4


def test_secret_detector_flags_known_patterns_not_prose() -> None:
    text = f'export KEY={KEY}\ntoken: "{TOKEN}"\n'
    found = find_secrets(text)
    assert [f["kind"] for f in found] == ["api-key", "github-token"]
    assert text[found[0]["start"]:found[0]["end"]] == KEY
    assert text[found[1]["start"]:found[1]["end"]] == TOKEN
    assert [f["preview"] for f in found] == ["sk-pro…", "ghp_Z9…"]
    assert KEY not in json.dumps(found, ensure_ascii=False)
    assert TOKEN not in json.dumps(found, ensure_ascii=False)


def test_ignores_prose_prefixes_and_lookalikes() -> None:
    prose = [
        "We use sk-learn for the baseline; the task-list is short.",
        "GitHub classic tokens start with the ghp_ prefix.",
        "desk-booking-service-for-the-kestrel-team",
        "xxx" + "ghp_" + "a" * 36,
        "my-sk-" + "a" * 24,  # a hyphen before sk- is part of the run
        "_sk-" + "a" * 24,
        "sk-" + "a" * 19,
        "ghp_" + "a" * 29,
        "",
    ]
    for text in prose:
        assert find_secrets(text) == [], text


def test_hyphen_starts_a_github_token_but_not_an_api_key() -> None:
    found = find_secrets(f"x-{TOKEN}")
    assert [(f["kind"], f["start"]) for f in found] == [("github-token", 2)]


def test_whole_run_sorted_by_position() -> None:
    text = f"({TOKEN}) then {KEY}."
    found = find_secrets(text)
    assert [f["kind"] for f in found] == ["github-token", "api-key"]
    assert found[0]["start"] == 1
    assert found[1]["end"] == len(text) - 1
