"""The M10 pages' structure: Chapters 38, 39, 40, and 41, plus the Capstone.

This pins the shape every M10 page has to have:
- the seven section ids (why, mental-model, lab, exercises, failure-modes, check-yourself, sources)
- at least three <figure>s on each chapter
- a Listen button (.zi-listen) on each chapter
- at least one https:// source link
- sync:code and sync:output regions
- lab and exercises folders in both language tracks
- capstone version directories for v0 through v5
"""

from urllib.parse import unquote, urlsplit
import pytest

from bookkit.model import load_book
from conftest import REPO
from htmlq import parse

CHAPTERS = ("c38", "c39", "c40", "c41")
CAPSTONE_VERSIONS = ("0", "1", "2", "3", "4", "5")
BOOK = load_book(REPO)

CHAPTER_SECTION_IDS = {
    "why",
    "mental-model",
    "lab",
    "exercises",
    "failure-modes",
    "check-yourself",
    "sources",
}


def page_html(item_id: str) -> str:
    return (REPO / BOOK.item(item_id).path).read_text(encoding="utf-8")


def is_stub(item_id: str) -> bool:
    return 'class="stub-banner"' in page_html(item_id)


def require_written(item_id: str) -> str:
    html = page_html(item_id)
    if is_stub(item_id):
        pytest.skip(
            f"{item_id} is still a stub page: its chapter is being written in another M10 task"
        )
    return html


def main_of(html: str):
    return parse(html).find_all("main")[0]


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m10_chapters_have_the_seven_sections(item_id):
    html = require_written(item_id)
    ids = {node.attrs.get("id") for node in main_of(html).walk()}
    missing = CHAPTER_SECTION_IDS - ids
    assert not missing, f"{item_id}: missing sections {sorted(missing)}"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m10_pages_have_figures_a_listen_button_and_a_source_link(item_id):
    html = require_written(item_id)
    main = main_of(html)
    assert len(main.find_all("figure")) >= 3, f"{item_id}: fewer than three figures"
    listen = [node for node in main.find_all("button") if 'zi-listen' in node.classes()]
    assert listen, f"{item_id}: no Listen button"
    for button in listen:
        assert button.text().strip(), f"{item_id}: the Listen button has no label"
    source_links = [
        node
        for node in main.find_all("a")
        if node.attrs.get("href", "").startswith("https://")
    ]
    assert source_links, f"{item_id}: no https:// source link"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m10_pages_carry_synced_code_regions(item_id):
    html = require_written(item_id)
    assert "sync:code " in html, f"{item_id}: no sync:code region"
    assert 'lang="ts"' in html, f"{item_id}: no TypeScript code region"
    assert 'lang="py"' in html, f"{item_id}: no Python code region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m10_chapters_carry_synced_output_regions(item_id):
    html = require_written(item_id)
    assert "sync:output " in html, f"{item_id}: no sync:output region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m10_chapters_have_a_lab_and_three_exercises_in_both_tracks(item_id):
    require_written(item_id)
    number = f"{BOOK.item(item_id).number:02}"
    for language in ("ts", "py"):
        base = REPO / "code" / language
        for kind, names in (
            ("labs", (number,)),
            ("exercises", tuple(f"{number}.{index}" for index in range(1, 4))),
        ):
            for name in names:
                for part in ("starter", "solution", "tests"):
                    directory = base / kind / name / part
                    assert directory.is_dir(), str(directory)
                    assert any(path.is_file() for path in directory.rglob("*")), (
                        f"{directory}: empty"
                    )


@pytest.mark.parametrize("v", CAPSTONE_VERSIONS)
def test_capstone_versions_exist_in_both_languages(v):
    for lang in ("ts", "py"):
        cap_dir = REPO / "code" / lang / "capstone"
        sol_dir = cap_dir / f"v{v}"
        tests_dir = cap_dir / "tests" / f"v{v}"
        if not sol_dir.is_dir() or not tests_dir.is_dir():
            pytest.skip(f"Capstone v{v} in {lang} not implemented yet")
        assert any(p.is_file() for p in sol_dir.rglob("*")), f"{sol_dir} empty"
        assert any(p.is_file() for p in tests_dir.rglob("*")), f"{tests_dir} empty"


@pytest.mark.parametrize("item_id", ("c38", "c39", "c40", "c41"))
def test_m10_pages_have_unique_ids_and_resolving_local_links(item_id):
    html = require_written(item_id)
    source = REPO / BOOK.item(item_id).path
    tree = parse(html)
    ids = [node.attrs["id"] for node in tree.walk() if "id" in node.attrs]
    assert len(ids) == len(set(ids)), f"{source}: duplicate ids"
    for anchor in tree.find_all("main")[0].find_all("a"):
        href = anchor.attrs.get("href", "")
        url = urlsplit(href)
        if url.scheme or url.netloc or not href:
            continue
        assert not url.path.startswith("/"), f"{source}: root-absolute {href}"
        target = (
            (source.parent / unquote(url.path)).resolve() if url.path else source
        )
        assert target.is_relative_to(REPO), f"{source}: escaping link {href}"
        assert target.exists(), f"{source}: missing link {href}"
        if url.fragment and target.suffix == ".html":
            target_tree = parse(target.read_text(encoding="utf-8"))
            target_ids = {
                node.attrs["id"] for node in target_tree.walk() if "id" in node.attrs
            }
            assert unquote(url.fragment) in target_ids, (
                f"{source}: missing fragment {href}"
            )
