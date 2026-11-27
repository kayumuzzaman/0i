from bookkit.checks import check_integrity
from bookkit.cli import main
from bookkit.model import load_book
from conftest import REPO, make_root, with_pages


def problems(tmp_path, mutate):
    return check_integrity(load_book(make_root(tmp_path, mutate)))


def test_unknown_ref(tmp_path):
    found = problems(tmp_path, lambda d: d["chapters"][1].update(requires=["c9"]))
    assert [p.code for p in found] == ["unknown-ref"]
    assert "c2" in found[0].message and "c9" in found[0].message


def _cycle(d):
    d["chapters"][0]["requires"] = ["c2"]
    d["chapters"][1]["requires"] = ["c1"]


def test_cycle(tmp_path):
    found = problems(tmp_path, _cycle)
    assert [p.code for p in found] == ["cycle"]
    assert "c1 -> c2 -> c1" in found[0].message


def test_dup_slug(tmp_path):
    found = problems(tmp_path, lambda d: d["chapters"][1].update(slug="01-a"))
    assert "dup-slug" in [p.code for p in found]


def test_chapter_numbering_gap(tmp_path):
    found = problems(tmp_path, lambda d: d["chapters"][1].update(number=3))
    assert [p.code for p in found] == ["chapter-numbering"]


def test_tool_missing_language(tmp_path):
    found = problems(tmp_path, lambda d: d["tools"][0].update(py=""))
    assert [p.code for p in found] == ["tool-missing-language"]


def test_unknown_part_and_dup_id(tmp_path):
    def mutate(d):
        d["chapters"][1].update(part="p5", id="c1")
    codes = {p.code for p in problems(tmp_path, mutate)}
    assert {"unknown-part", "dup-id"} <= codes


def test_cli_check_prints_one_line_per_problem(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("BOOK_ROOT", str(with_pages(make_root(tmp_path, _cycle))))
    assert main(["check"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [cycle]" in err and "Traceback" not in err
    assert len(err.strip().splitlines()) == 1


def test_cli_check_reports_schema_errors_without_traceback(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("BOOK_ROOT", str(make_root(tmp_path, drop="chapters")))
    assert main(["check"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [schema]" in err and "Traceback" not in err


def test_cli_check_passes_on_real_book(monkeypatch, capsys):
    monkeypatch.setenv("BOOK_ROOT", str(REPO))
    assert main(["check"]) == 0


def test_real_book_has_no_integrity_problems():
    assert check_integrity(load_book(REPO)) == []


def _cycles(tmp_path, mutate):
    return [p for p in problems(tmp_path, mutate) if p.code == "cycle"]


def _add_c3_c4(d):
    for n in (3, 4):
        d["chapters"].append({**d["chapters"][0], "id": f"c{n}", "number": n, "slug": f"0{n}-x"})


def test_self_loop_is_one_cycle(tmp_path):
    found = _cycles(tmp_path, lambda d: d["chapters"][0].update(requires=["c1"]))
    assert len(found) == 1 and "c1 -> c1" in found[0].message


def test_overlapping_cycles_each_reported_once(tmp_path):
    def mutate(d):
        _add_c3_c4(d)
        d["chapters"][0]["requires"] = ["c2", "c3"]
        d["chapters"][1]["requires"] = ["c1"]
        d["chapters"][2]["requires"] = ["c1"]
    found = _cycles(tmp_path, mutate)
    assert sorted(p.message for p in found) == [
        "requires cycle: c1 -> c2 -> c1",
        "requires cycle: c1 -> c3 -> c1",
    ]


def test_diamond_dag_has_no_cycle(tmp_path):
    def mutate(d):
        _add_c3_c4(d)
        d["chapters"][1]["requires"] = ["c1"]
        d["chapters"][2]["requires"] = ["c1"]
        d["chapters"][3]["requires"] = ["c2", "c3"]
    assert _cycles(tmp_path, mutate) == []


def test_non_utf8_book_json_is_a_json_problem(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path)
    (root / "data" / "book.json").write_bytes(b"\xff\xfe\x00bad")
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [json]" in err and "Traceback" not in err


def test_malformed_schema_is_a_schema_problem(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path)
    (root / "data" / "schema" / "book.schema.json").write_text('{"type": 12}')
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [schema]" in err and "Traceback" not in err
