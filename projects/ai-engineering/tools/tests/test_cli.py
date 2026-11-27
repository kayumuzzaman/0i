from bookkit.cli import main


def test_unknown_command_returns_2(capsys):
    assert main(["nope"]) == 2
    assert "usage:" in capsys.readouterr().err


def test_no_args_returns_2():
    assert main([]) == 2
