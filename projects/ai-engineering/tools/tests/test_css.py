"""The book stylesheet must not carry rules for features no page emits (I3)."""

from conftest import REPO

# Old masthead, language switch, legacy home blocks and the removed paths page.
# `.stub-banner` is deliberately kept: render_status_banner can still emit it.
LEGACY_SELECTORS = (
    ".brand-mark",
    ".lang-switch",
    ".button-primary",
    ".hero-actions",
    ".project-list",
    ".path-items",
    "main > .path",
)


def test_removed_layout_rules_are_gone():
    css = (REPO / "assets/css/book.css").read_text(encoding="utf-8")
    for selector in LEGACY_SELECTORS:
        assert selector not in css, f"unused legacy rule {selector} is still in book.css"


def test_shared_home_rules_are_present():
    css = (REPO / "assets/css/book.css").read_text(encoding="utf-8")
    for selector in (".statline", ".strip", ".partmap-grid", ".toc.topic-grid",
                     ".chapters a", ".section-head .link"):
        assert selector in css


def test_review2_home_matches_the_book_kit_values():
    """REVIEW-2 flags 1-3: phone chip wrap, green start button, Node row grid."""
    css = (REPO / "assets/css/book.css").read_text(encoding="utf-8")
    assert ".strip .dchip {\n    max-width: 100%;\n    white-space: normal;\n    overflow-wrap: anywhere;\n  }" in css
    assert "background: var(--go);\n  color: var(--go-ink);" in css
    assert "grid-template-columns: 2.2rem minmax(0, 1fr) auto;" in css
    assert "grid-template-columns: 5.5rem minmax(0, 1fr) auto;" not in css
    assert "border-top: 3px solid var(--book-ink);" not in css
    assert "background: var(--paper-2);\n  overflow: hidden;" not in css
    # The home chapter rows are one framed list on the card colour, as in the kit.
    chapters_rule = css.split("\n.chapters {\n", 1)[1].split("}", 1)[0]
    assert "background: var(--card);" in chapters_rule
    assert "var(--paper-2)" not in chapters_rule


def test_review3_home_uses_book_kit_rules():
    """REVIEW-3: no AI-only home overrides that conflict with the kit CSS."""
    css = (REPO / "assets/css/book.css").read_text(encoding="utf-8")
    for gone in ("#contents {\n  display: grid;", ".home .tag-row",
                 ".part-count {\n  font-size: 0.86rem",
                 ".chapters a {\n    grid-template-columns: minmax(0, 1fr) auto;"):
        assert gone not in css, gone
    for wanted in (".tag-row {\n  display: flex", "font-weight: 400;",
                ".hero .strip {\n    order: 1;",
                "grid-template-columns: 1.9rem minmax(0, 1fr);",
                ".chapters .state {\n    grid-column: 2;",
                ".partmap-grid {\n    grid-template-columns: repeat(2, minmax(0, 1fr));"):
        assert wanted in css, wanted

