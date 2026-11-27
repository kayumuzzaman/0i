"""The M5 pages' structure: Chapters 12 to 15 and Project C.

This pins the shape every M5 page has to have:

- the seven section ids (``why``, ``mental-model``, ``lab``, ``exercises``,
  ``failure-modes``, ``check-yourself`` and ``sources``) on the four chapters
- the project shape on Project C, the way Project A and Project B have it
- at least three ``<figure>``s
- a Listen button (``.zi-listen``)
- at least one ``https://`` source link
- a ``sync:code`` region, and a ``sync:output`` region on the chapters
- the starter, solution and tests folders for the lab and for each of the
  chapter's three exercises, in both language tracks, and for Project C

**Why some cases skip.** Chapters 12 to 15 and Project C are built by five
other M5 tasks, in parallel with this one. While a page is still a stub -- the
placeholder the book ships before its chapter is written -- there is nothing to
check, so the case skips with a reason that names the page. The moment the page
is written the skip turns into a full, strict check: nothing is relaxed, and a
page that is present but incomplete fails.

A stub page is recognised by the ``stub-banner`` the book renders in the
``sync:status-banner`` region of a placeholder page. A written page has an
empty status-banner region, exactly as Chapter 7 does.
"""

import re
from urllib.parse import unquote, urlsplit

import pytest

from bookkit.model import load_book
from conftest import REPO
from htmlq import parse

M5 = ("c12", "c13", "c14", "c15", "pC")
CHAPTERS = ("c12", "c13", "c14", "c15")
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

# The project shape, the way Project A (the M3 project) and Project B (the M4
# project) have it: a brief, what has to be true, the architecture, the
# interface, how to run and build it, how to extend it, how it is accepted, the
# ways it fails and where the sources are.
PROJECT_SECTION_IDS = {
    "brief",
    "requirements",
    "architecture",
    "run",
    "build",
    "extend",
    "acceptance",
    "failure-modes",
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
            "another M5 task, so there is nothing to check yet"
        )
    return html


def main_of(html: str):
    return parse(html).find_all("main")[0]


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m5_chapters_have_the_seven_sections(item_id):
    html = require_written(item_id)
    ids = {node.attrs.get("id") for node in main_of(html).walk()}
    missing = CHAPTER_SECTION_IDS - ids
    assert not missing, f"{item_id}: missing sections {sorted(missing)}"


def test_m5_project_c_has_the_project_sections():
    html = require_written("pC")
    ids = {node.attrs.get("id") for node in main_of(html).walk()}
    missing = PROJECT_SECTION_IDS - ids
    assert not missing, f"pC: missing sections {sorted(missing)}"


@pytest.mark.parametrize("item_id", M5)
def test_m5_pages_have_figures_a_listen_button_and_a_source_link(item_id):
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


@pytest.mark.parametrize("item_id", M5)
def test_m5_pages_carry_synced_code_regions(item_id):
    html = require_written(item_id)
    assert "sync:code " in html, f"{item_id}: no sync:code region"
    assert 'lang="ts"' in html, f"{item_id}: no TypeScript code region"
    assert 'lang="py"' in html, f"{item_id}: no Python code region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m5_chapters_carry_synced_output_regions(item_id):
    # A chapter shows what its code printed. A project page does not: Project A,
    # the M3 project, and Project B, the M4 project, carry sync:code regions and
    # no sync:output region, so the chapters are the ones held to this.
    html = require_written(item_id)
    assert "sync:output " in html, f"{item_id}: no sync:output region"


@pytest.mark.parametrize("item_id", CHAPTERS)
def test_m5_chapters_have_a_lab_and_three_exercises_in_both_tracks(item_id):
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


def test_m5_project_c_has_a_starter_a_solution_and_tests_in_both_tracks():
    require_written("pC")
    for language in ("ts", "py"):
        base = REPO / "code" / language / "projects" / "c-docs-qa"
        for part in ("starter", "solution", "tests"):
            directory = base / part
            assert directory.is_dir(), str(directory)
            assert any(path.is_file() for path in directory.rglob("*")), (
                f"{directory}: empty"
            )


@pytest.mark.parametrize("item_id", M5)
def test_m5_pages_have_unique_ids_and_resolving_local_links(item_id):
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
        if re.fullmatch(r"(?:\.\./)+", url.path):
            continue  # the Zero Index back-link intentionally leaves this book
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


@pytest.mark.parametrize(
    ("item_id", "needs"),
    (
        # Chapter 12 embeds: it uses the shared retrieval layer's embedding
        # lookup and the cosine similarity.
        ("c12", ("shared/retrieval", "shared/metrics")),
        # Chapter 13 searches: it builds an index and searches it, and it
        # measures the result with the shared metrics.
        ("c13", ("shared/retrieval", "shared/metrics")),
        # Chapter 14 retrieves and generates: it chunks, retrieves and measures.
        ("c14", ("shared/retrieval", "shared/metrics")),
        # Chapter 15 reranks and filters: it uses the reranker, the access
        # filter and the retrieval metrics.
        ("c15", ("shared/retrieval", "shared/metrics")),
        # Project C is the docs Q&A service: it does all of it.
        ("pC", ("shared/retrieval", "shared/metrics")),
    ),
)
def test_m5_pages_name_the_shared_layer_not_a_private_copy(item_id, needs):
    """The pages must point at the one shared implementation, not a private copy.

    The shared retrieval layer is the one implementation of the chunker, the
    similarity, the top-k search, the access filter and the reranker, and the
    shared metrics module is the one implementation of recall@k, MRR and nDCG.
    A page that inlines its own copy of the arithmetic would put two different
    numbers for the same query in the book, so the pages have to name the
    shared module. The TypeScript path is spelled with a slash; the Python
    import path uses a dot.
    """
    html = require_written(item_id)
    for module in needs:
        dotted = module.replace("/", ".")
        assert module in html or dotted in html, f"{item_id}: no reference to {module}"
