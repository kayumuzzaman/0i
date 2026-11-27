import json
from datetime import date

import pytest

from bookkit.cli import main
from bookkit.facts import Fact, check_facts, load_facts, render_fact
from bookkit.regions import Region, RenderError
from conftest import make_root, with_pages

SRC = "https://example.com/docs"


def _fact(checked: date) -> dict[str, Fact]:
    return {"quota": Fact("quota", "120", "core-hours a month", SRC, checked)}


def _region(fact_id: str | None) -> Region:
    attrs = {} if fact_id is None else {"id": fact_id}
    return Region("fact", attrs, 0, 0, "")


def _write_facts(root, data):
    (root / "data" / "facts.json").write_text(json.dumps(data))


def _write_rendered_fact(root, fact_id: str, page: str = "chapters/01-a.html") -> None:
    """Put a `sync:fact` region for `fact_id` on a page of the fixture book."""
    target = root / page
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(f'<p><!-- sync:fact id="{fact_id}" -->value<!-- /sync:fact --></p>', encoding="utf-8")


def test_stale_after_90_days():
    problems = check_facts(_fact(date(2026, 1, 1)), date(2026, 11, 8))
    assert [(p.level, p.code, p.where) for p in problems] == [("warning", "fact-stale", "quota")]
    assert check_facts(_fact(date(2026, 11, 7)), date(2026, 11, 8)) == []


def test_stale_boundary_is_strictly_more_than_90_days():
    assert check_facts(_fact(date(2026, 8, 10)), date(2026, 11, 8)) == []  # exactly 90 days
    assert len(check_facts(_fact(date(2026, 8, 9)), date(2026, 11, 8))) == 1  # 91 days


def test_future_verification_is_an_error_not_fresh_evidence():
    problems = check_facts(_fact(date(2026, 11, 18)), date(2026, 11, 17))
    assert [(p.level, p.code, p.where) for p in problems] == [("error", "fact-future", "quota")]
    assert check_facts(_fact(date(2026, 11, 17)), date(2026, 11, 17)) == []


def test_future_fact_fails_the_cli(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    _write_facts(root, {"future": {"value": "1", "unit": "x", "source": SRC, "checked": "2999-01-01"}})
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    assert "ERROR [fact-future]" in capsys.readouterr().err


def test_render_fact_value():
    assert render_fact(_fact(date(2026, 11, 7)), _region("quota")) == "120"


@pytest.mark.parametrize("fact_id", ["nope", None])
def test_unknown_fact_raises(fact_id):
    with pytest.raises(RenderError) as exc:
        render_fact(_fact(date(2026, 11, 7)), _region(fact_id))
    assert exc.value.code == "fact-unknown"
    if fact_id:
        assert fact_id in exc.value.message


def test_load_facts_reads_real_file(repo):
    facts = load_facts(repo)
    assert facts["codespaces-free-core-hours"].value == "120"
    assert facts["codespaces-free-storage"].checked == date(2026, 11, 7)


def test_load_facts_bad_json_is_a_problem(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path)
    (root / "data" / "facts.json").write_text("{nope")
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    assert "ERROR [json]" in capsys.readouterr().err


def test_malformed_fact_entry_is_a_problem(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path)
    _write_facts(root, {"a": {"value": "1", "unit": "x", "source": SRC, "checked": "not-a-date"}})
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    assert "ERROR [json]" in capsys.readouterr().err


def test_check_exit_code_ignores_warnings(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    _write_facts(root, {"old": {"value": "1", "unit": "x", "source": SRC, "checked": "2020-01-01"}})
    _write_rendered_fact(root, "old")
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 0
    assert "WARNING [fact-stale]" in capsys.readouterr().err


def test_check_errors_on_missing_facts_file(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    (root / "data" / "facts.json").unlink()
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    assert "ERROR [missing-file]" in capsys.readouterr().err


def test_a_fact_that_nothing_renders_is_an_error(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    _write_facts(root, {"orphan": {"value": "1", "unit": "x", "source": SRC, "checked": "2026-11-21"}})
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    assert "ERROR [fact-orphan]" in capsys.readouterr().err


def test_a_rendered_fact_is_not_an_orphan(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    _write_facts(root, {"shown": {"value": "1", "unit": "x", "source": SRC, "checked": "2026-11-21"}})
    _write_rendered_fact(root, "shown")
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 0
    assert "fact-orphan" not in capsys.readouterr().err


def test_the_real_book_has_no_orphan_facts(repo, monkeypatch, capsys):
    """Every registry entry in the shipped book is rendered by some `sync:fact` region."""
    monkeypatch.setenv("BOOK_ROOT", str(repo))
    assert main(["check"]) == 0
    assert "fact-orphan" not in capsys.readouterr().err
