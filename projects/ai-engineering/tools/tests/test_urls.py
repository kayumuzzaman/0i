from bookkit.urls import find_root_absolute, rel_prefix


def test_rel_prefix():
    assert rel_prefix("index.html") == ""
    assert rel_prefix("chapters/05-x.html") == "../"
    assert rel_prefix("a/b/c.html") == "../../"


def test_find_root_absolute():
    html = '<a href="/x">1</a><img src="/img/a.png"><a href="//cdn">2</a><a href="x">3</a><a href="../y">4</a>'
    assert find_root_absolute(html) == ["/x", "/img/a.png"]
