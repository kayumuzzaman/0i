"""The M9 pages' structure: Chapters 34, 35, and 37, plus Appendix F.

This pins the shape every M9 page has to have:

- the seven section ids (``why``, ``mental-model``, ``lab``, ``exercises``,
  ``failure-modes``, ``check-yourself`` and ``sources``) on the three chapters
- at least three ``<figure>``s on each chapter
- a Listen button (``.zi-listen``) on each chapter
- at least one ``https://`` source link
- a ``sync:code`` region, and a ``sync:output`` region on the chapters
- the starter, solution and tests folders for the lab and for each of the
  chapter's three exercises, in both language tracks
- Appendix F containing the AI design-doc template and framework sections

A stub page is recognised by the ``stub-banner`` the book renders in the
``sync:status-banner`` region of a placeholder page. A written page has an
empty status-banner region.
"""

from urllib.parse import unquote, urlsplit

import pytest

from bookkit.model import load_book
from conftest import REPO
from htmlq import parse

M9 = ("c34", "c35", "c37", "aF")
CHAPTERS = ("c34", "c35", "c37")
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
    """True while the page is still the placeholder the book ships."""
    return 'class="stub-banner"' in page_html(item_id)


def require_written(item_id: str) -> str:
    """The page's HTML, or a skip while the page is still a stub."""
    html = page_html(item_id)
    if is_stub(item_id):
        pytest.skip(
            f"{item_id} is still a stub page: its chapter is being written in "
            "another M9 task, so there is nothing to check yet"
        )
    return html


def main_of(html: str):
    return parse(html).find_all("main")[0]


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m9_chapters_have_the_seven_sections(item_id):
    html = require_written(item_id)
    ids = {node.attrs.get("id") for node in main_of(html).walk()}
    missing = CHAPTER_SECTION_IDS - ids
    assert not missing, f"{item_id}: missing sections {sorted(missing)}"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m9_pages_have_figures_a_listen_button_and_a_source_link(item_id):
    html = require_written(item_id)
    main = main_of(html)
    assert len(main.find_all("figure")) >= 3, f"{item_id}: fewer than three figures"
    listen = [
        node for node in main.find_all("button") if 'zi-listen' in node.classes()
    ]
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
def test_m9_pages_carry_synced_code_regions(item_id):
    html = require_written(item_id)
    assert "sync:code " in html, f"{item_id}: no sync:code region"
    assert 'lang="ts"' in html, f"{item_id}: no TypeScript code region"
    assert 'lang="py"' in html, f"{item_id}: no Python code region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m9_chapters_carry_synced_output_regions(item_id):
    html = require_written(item_id)
    assert "sync:output " in html, f"{item_id}: no sync:output region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m9_chapters_have_a_lab_and_three_exercises_in_both_tracks(item_id):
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


@pytest.mark.parametrize("item_id", ("c34", "c35", "c37", "aF"))
def test_m9_pages_have_unique_ids_and_resolving_local_links(item_id):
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


def test_appendix_f_design_doc_template_and_framework():
    html = require_written("aF")
    main = main_of(html)
    ids = {node.attrs.get("id") for node in main.walk()}
    assert "template" in ids or "design-doc-template" in ids, "Appendix F missing design doc template"
    assert "framework" in ids or "system-design-framework" in ids, "Appendix F missing system design framework"
    assert "cheat-sheet" in ids or "estimation-cheat-sheet" in ids, "Appendix F missing estimation cheat sheet"
