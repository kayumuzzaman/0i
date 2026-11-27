import pytest

from bookkit.regions import RegionError, parse_regions, replace_regions

PAGE = (
    "<p>before</p>\n"
    '<!-- sync:fact id="x" -->old\n body<!-- /sync:fact -->\n'
    "<p>mid  \t</p>\r\n"
    "<!-- sync:nav -->\n<!-- /sync:nav -->\n"
    "tail"
)


def test_parse_two_regions():
    regions = parse_regions(PAGE, "p.html")
    assert [(r.name, r.attrs) for r in regions] == [("fact", {"id": "x"}), ("nav", {})]
    assert regions[0].body == "old\n body"
    assert PAGE[regions[0].start:regions[0].end] == regions[0].body


def test_nested_open_raises():
    html = "<!-- sync:alpha -->x<!-- sync:beta -->y<!-- /sync:beta --><!-- /sync:alpha -->"
    with pytest.raises(RegionError) as exc:
        parse_regions(html, "p.html")
    assert "'alpha'" in str(exc.value) and "'beta'" in str(exc.value) and "p.html" in str(exc.value)


def test_unmatched_close_raises():
    with pytest.raises(RegionError) as exc:
        parse_regions("x<!-- /sync:lost -->", "p.html")
    assert "'lost'" in str(exc.value) and "p.html" in str(exc.value)


def test_name_mismatch_raises():
    with pytest.raises(RegionError) as exc:
        parse_regions("<!-- sync:alpha -->x<!-- /sync:beta -->", "p.html")
    assert "'alpha'" in str(exc.value) and "beta" in str(exc.value) and "p.html" in str(exc.value)


def test_eof_inside_region_raises():
    with pytest.raises(RegionError) as exc:
        parse_regions("<!-- sync:open -->x", "p.html")
    assert "'open'" in str(exc.value) and "p.html" in str(exc.value)


def render(region):
    return f"[{region.name}:{region.attrs.get('id', '')}]"


def test_replace_keeps_outside_text_byte_for_byte():
    out = replace_regions(PAGE, "p.html", render)
    assert out == (
        "<p>before</p>\n"
        '<!-- sync:fact id="x" -->[fact:x]<!-- /sync:fact -->\n'
        "<p>mid  \t</p>\r\n"
        "<!-- sync:nav -->[nav:]<!-- /sync:nav -->\n"
        "tail"
    )


def test_replace_is_idempotent():
    once = replace_regions(PAGE, "p.html", render)
    assert replace_regions(once, "p.html", render) == once


def test_replace_without_regions_is_identity():
    assert replace_regions("<p>a</p>", "p.html", render) == "<p>a</p>"
