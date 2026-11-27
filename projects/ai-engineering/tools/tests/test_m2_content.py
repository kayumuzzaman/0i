from urllib.parse import unquote, urlsplit

import pytest

from bookkit.model import load_book
from bookkit.roadmaps import load_roadmap
from conftest import REPO
from htmlq import parse

M2 = ("c1", "c2", "c3", "c4", "aD", "aE")
BOOK = load_book(REPO)
ROADMAP = load_roadmap(REPO)


@pytest.mark.parametrize("item_id", M2)
def test_m2_topics_have_visible_teaching_locations(item_id):
    item = BOOK.item(item_id)
    tree = parse((REPO / item.path).read_text(encoding="utf-8"))
    main = tree.find_all("main")[0]
    mapped = {
        topic["id"] for topic in ROADMAP["topics"] if item_id in topic["chapters"]
    }
    anchors = {
        node.attrs["data-topic"]: node
        for node in main.walk()
        if "data-topic" in node.attrs
    }
    assert mapped <= anchors.keys(), f"{item_id}: missing {sorted(mapped - anchors.keys())}"
    for topic in mapped:
        node = anchors[topic]
        while node is not main:
            assert "hidden" not in node.attrs, f"{item_id}: hidden topic {topic}"
            assert node.attrs.get("aria-hidden") != "true"
            node = node.parent
        container = anchors[topic]
        while container.parent and container.tag not in {
            "section", "p", "li", "td", "dt", "dd"
        }:
            container = container.parent
        assert container.text().strip(), f"{item_id}: empty topic location {topic}"


@pytest.mark.parametrize("item_id", M2)
def test_m2_ids_and_local_fragments_resolve_even_while_draft(item_id):
    source = REPO / BOOK.item(item_id).path
    tree = parse(source.read_text(encoding="utf-8"))
    ids = [node.attrs["id"] for node in tree.walk() if "id" in node.attrs]
    assert len(ids) == len(set(ids)), f"{source}: duplicate ids"
    for anchor in tree.find_all("main")[0].find_all("a"):
        href = anchor.attrs.get("href", "")
        url = urlsplit(href)
        if url.scheme or url.netloc or not href:
            continue
        assert not url.path.startswith("/"), f"{source}: root-absolute {href}"
        target = (source.parent / unquote(url.path)).resolve() if url.path else source
        assert target.is_relative_to(REPO), f"{source}: escaping link {href}"
        assert target.exists(), f"{source}: missing link {href}"
        if url.fragment and target.suffix == ".html":
            target_tree = parse(target.read_text(encoding="utf-8"))
            target_ids = {
                node.attrs["id"] for node in target_tree.walk() if "id" in node.attrs
            }
            assert unquote(url.fragment) in target_ids, f"{source}: missing fragment {href}"


@pytest.mark.parametrize("item_id", ("c1", "c2", "c3", "c4"))
def test_m2_chapters_have_practice_figures_and_sources(item_id):
    item = BOOK.item(item_id)
    html = (REPO / item.path).read_text(encoding="utf-8")
    main = parse(html).find_all("main")[0]
    ids = {node.attrs.get("id") for node in main.walk()}
    assert {
        "why", "mental-model", "lab", "exercises", "failure-modes",
        "check-yourself", "sources",
    } <= ids
    assert len(main.find_all("figure")) >= 3
    assert any('zi-listen' in node.classes() for node in main.find_all("button"))
    source_links = [
        node for node in main.find_all("a")
        if node.attrs.get("href", "").startswith("https://")
    ]
    assert source_links
    if item_id != "c1":
        assert 'sync:code ' in html
        assert 'sync:output ' in html
        assert 'lang="ts"' in html and 'lang="py"' in html
        for language in ("ts", "py"):
            base = REPO / "code" / language
            number = f"{item.number:02}"
            for kind, names in (
                ("labs", (number,)),
                ("exercises", tuple(f"{number}.{index}" for index in range(1, 4))),
            ):
                for name in names:
                    for part in ("starter", "solution", "tests"):
                        directory = base / kind / name / part
                        assert directory.is_dir(), str(directory)
                        assert any(path.is_file() for path in directory.rglob("*"))


@pytest.mark.parametrize(
    ("item_id", "anchors"),
    (
        ("aD", {"python", "typescript", "sql", "git", "rest", "docker", "notebooks", "tensors"}),
        ("aE", {"vectors", "probability", "softmax", "gradients", "confidence-intervals", "significance", "pass-at-k", "training", "metrics"}),
    ),
)
def test_m2_appendix_prerequisite_anchors_exist(item_id, anchors):
    main = parse((REPO / BOOK.item(item_id).path).read_text(encoding="utf-8")).find_all("main")[0]
    assert anchors <= {node.attrs.get("id") for node in main.walk()}
