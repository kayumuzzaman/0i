import json
from pathlib import Path

from bookkit.checks import Problem
from bookkit.model import load_book
from bookkit.roadmaps import (
    ROADMAPS,
    check_roadmap,
    extract_topics,
    load_roadmap,
    load_snapshot_topics,
    map_from_spec,
)
from conftest import REPO, make_root

COUNTS = {
    "ai-engineer": (22, 168),
    "ai-agents": (34, 67),
    "prompt-engineering": (7, 40),
    "ai-red-teaming": (5, 59),
    "ai-product-builder": (7, 45),
    "mlops": (13, 49),
    "inference-engineering": (27, 111),
    "claude-code": (19, 127),
    "vibe-coding": (10, 8),
    "forward-deployed-engineer": (21, 73),
}


def raw(slug):
    return json.loads((REPO / "data" / "roadmaps" / "raw" / f"{slug}.json").read_text())


def codes(problems):
    return sorted(p.code for p in problems)


def topic(slug, n, **kw):
    return {"id": f"{slug}:{n}", "label": f"T{n}", "roadmap": slug, "kind": "topic", **kw}


def entry(slug, n, chapters, depth="deep", **kw):
    return {"id": f"{slug}:{n}", "label": f"T{n}", "roadmap": slug, "chapters": chapters, "depth": depth, **kw}


def book_of(tmp_path):
    return load_book(make_root(tmp_path))


def test_roadmaps_constant():
    assert set(ROADMAPS) == set(COUNTS) and len(ROADMAPS) == 10


def test_extract_counts():
    for slug, (topics, subtopics) in COUNTS.items():
        got = extract_topics(raw(slug), slug)
        assert sum(t["kind"] == "topic" for t in got) == topics, slug
        assert sum(t["kind"] == "subtopic" for t in got) == subtopics, slug


def test_extract_shape():
    first = extract_topics(raw("ai-engineer"), "ai-engineer")[0]
    assert set(first) == {"id", "label", "roadmap", "kind"}
    assert first["id"].startswith("ai-engineer:") and first["roadmap"] == "ai-engineer"


def test_missing_topic_flagged(tmp_path):
    book = book_of(tmp_path)
    problems = check_roadmap(tmp_path, book, {"topics": []}, [topic("ai-engineer", 1)], final=False)
    assert codes(problems) == ["roadmap-missing-topic"]


def test_check_roadmap_flags_unmapped_and_not_deep(tmp_path):
    book = book_of(tmp_path)
    cid = book.chapters[0].id
    rm = {"topics": [entry("ai-engineer", 1, []), entry("ai-engineer", 2, [cid], "overview")]}
    snap = [topic("ai-engineer", 1), topic("ai-engineer", 2)]
    assert codes(check_roadmap(tmp_path, book, rm, snap, final=False)) == ["roadmap-not-deep", "roadmap-unmapped"]


def test_overview_allowed_outside_ai_engineer(tmp_path):
    book = book_of(tmp_path)
    cid = book.chapters[0].id
    rm = {"topics": [entry("ai-agents", 1, [cid], "overview"), entry("audit", "C3", [cid], "overview")]}
    assert check_roadmap(tmp_path, book, rm, [topic("ai-agents", 1)], final=False) == []


def test_unknown_chapter(tmp_path):
    book = book_of(tmp_path)
    rm = {"topics": [entry("ai-engineer", 1, ["c999"])]}
    assert codes(check_roadmap(tmp_path, book, rm, [topic("ai-engineer", 1)], final=False)) == ["roadmap-unknown-chapter"]


def test_out_of_scope_rules(tmp_path):
    book = book_of(tmp_path)
    snap = [topic("mlops", 1), topic("mlops", 2), topic("prompt-engineering", 3)]

    def run(entries):
        return codes(check_roadmap(tmp_path, book, {"topics": entries}, snap, final=False))

    ok = entry("mlops", 1, [], "out-of-scope", note="not LLM related")
    no_note = entry("mlops", 2, [], "out-of-scope")
    wrong = entry("prompt-engineering", 3, [], "out-of-scope", note="n")
    assert run([ok, entry("mlops", 2, [], "out-of-scope", note="x"), entry("prompt-engineering", 3, [], "deep")]) == [
        "roadmap-unmapped"
    ]
    assert run([ok, no_note, wrong]) == ["roadmap-out-of-scope-note"] * 2


def _finished_book(tmp_path, status):
    def mutate(d):
        d["chapters"][0]["status"] = status

    root = make_root(tmp_path, mutate)
    return root, load_book(root)


def test_finished_chapter_needs_topic_anchor(tmp_path):
    root, book = _finished_book(tmp_path, "finished")
    ch = book.chapters[0]
    page = root / ch.path
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text("<html><body><h1>x</h1></body></html>")
    rm = {"topics": [entry("ai-engineer", 1, [ch.id])]}
    snap = [topic("ai-engineer", 1)]
    assert codes(check_roadmap(root, book, rm, snap, final=False)) == ["roadmap-topic-not-on-page"]
    page.write_text('<html><body><section data-topic="ai-engineer:1"></section></body></html>')
    assert check_roadmap(root, book, rm, snap, final=False) == []


def test_finished_chapter_with_missing_page_is_flagged(tmp_path):
    root, book = _finished_book(tmp_path, "finished")
    rm = {"topics": [entry("ai-engineer", 1, [book.chapters[0].id])]}
    assert codes(check_roadmap(root, book, rm, [topic("ai-engineer", 1)], final=False)) == ["roadmap-topic-not-on-page"]


def test_stub_chapter_not_checked_for_anchor(tmp_path):
    root, book = _finished_book(tmp_path, "stub")
    rm = {"topics": [entry("ai-engineer", 1, [book.chapters[0].id])]}
    assert check_roadmap(root, book, rm, [topic("ai-engineer", 1)], final=False) == []


def test_final_requires_finished(tmp_path):
    root, book = _finished_book(tmp_path, "stub")
    rm = {"topics": [entry("ai-engineer", 1, [book.chapters[0].id])]}
    snap = [topic("ai-engineer", 1)]
    assert check_roadmap(root, book, rm, snap, final=False) == []
    assert codes(check_roadmap(root, book, rm, snap, final=True)) == ["roadmap-unfinished"]


def test_map_from_spec_matching():
    spec = (
        "**Ch 1. A**\n- **Topics:** Tokens, the common terms (LLM, Top-K), Zero-Shot.\n- **Lab:** x\n\n"
        "**Ch 2. B**\n- **Topics:** tokens, Function Calling (an introduction).\n"
    )
    got = map_from_spec(spec, [
        {"id": "x:1", "label": "TOKENS"}, {"id": "x:2", "label": "Top K"},
        {"id": "x:3", "label": "Function Calling"}, {"id": "x:4", "label": "Nothing"},
    ])
    assert got == {"x:1": ["c1", "c2"], "x:2": ["c1"], "x:3": ["c2"]}


def test_real_roadmap_passes():
    rm = load_roadmap(REPO)
    problems = check_roadmap(REPO, load_book(REPO), rm, load_snapshot_topics(REPO), final=False)
    assert problems == [], "\n".join(p.format() for p in problems[:20])


def test_missing_roadmap_files_are_problems_not_tracebacks(tmp_path):
    from bookkit.roadmaps import roadmap_problems

    root = make_root(tmp_path)
    (root / "data" / "roadmap.json").unlink()
    got = roadmap_problems(root, load_book(root), final=False)
    assert "missing-file" in codes(got)
    (root / "data" / "roadmap.json").write_text("{nope")
    assert "json" in codes(roadmap_problems(root, load_book(root), final=False))


def test_refresh_never_overwrites(tmp_path):
    from bookkit.roadmaps import refresh_snapshots

    (tmp_path / "data" / "roadmaps" / "raw").mkdir(parents=True)
    old = {"nodes": [{"id": "a", "type": "topic", "data": {"label": "Old"}}, {"id": "b", "type": "topic", "data": {"label": "Same"}}]}
    new = {"nodes": [{"id": "b", "type": "topic", "data": {"label": "Same"}}, {"id": "c", "type": "subtopic", "data": {"label": "Fresh"}}]}
    target = tmp_path / "data" / "roadmaps" / "raw" / "ai-engineer.json"
    target.write_text(json.dumps(old))
    lines = []
    assert refresh_snapshots(tmp_path, fetch=lambda slug: new, out=lines.append) == 0
    assert json.loads(target.read_text()) == old
    assert "  + Fresh" in lines and "  - Old" in lines
    assert (tmp_path / "data" / "roadmaps" / "raw" / "mlops.json").exists()  # missing ones are written


def test_refresh_reports_fetch_failure(tmp_path):
    from bookkit.roadmaps import refresh_snapshots

    def boom(slug):
        raise OSError("offline")

    lines = []
    assert refresh_snapshots(tmp_path, fetch=boom, out=lambda x: None, err=lines.append) == 1
    assert any("ERROR [fetch-failed]" in x and "offline" in x for x in lines)


def test_appendix_id_accepted(tmp_path):
    def add(d):
        d["appendices"].append({"id": "aA", "letter": "A", "title": "A", "slug": "a", "milestone": "M1", "status": "stub", "hours": 1})

    book = load_book(make_root(tmp_path, add))
    app = book.appendices[0].id
    rm = {"topics": [entry("ai-engineer", 1, [app])]}
    assert check_roadmap(tmp_path, book, rm, [topic("ai-engineer", 1)], final=False) == []
    assert codes(check_roadmap(tmp_path, book, rm, [topic("ai-engineer", 1)], final=True)) == ["roadmap-unfinished"]
