import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType
from typing import Any, get_type_hints

import pytest

ROOT = Path(__file__).resolve().parents[1]


def module(path: Path, name: str) -> ModuleType:
    sys.path.insert(0, str(path.parent))
    try:
        spec = importlib.util.spec_from_file_location(name, path)
        assert spec and spec.loader
        loaded = importlib.util.module_from_spec(spec)
        sys.modules[name] = loaded
        spec.loader.exec_module(loaded)
        return loaded
    finally:
        sys.path.pop(0)


@pytest.mark.parametrize("name", ["streams", "settings", "cache_cost"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "07" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "07" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "examples" / "07" / f"{name}.txt").read_text()


def test_lab_chatkit_declares_the_documented_contract() -> None:
    contract = module(ROOT / "examples" / "07" / "contract.py", "chapter07_contract")
    kit = module(ROOT / "labs" / "07" / "solution" / "chatkit.py", "chapter07_chatkit")
    def shape(typed_dict: Any) -> dict[str, str]:
        hints = get_type_hints(typed_dict, include_extras=True)
        return {
            key: str(hint).replace("chapter07_chatkit.", "").replace("chapter07_contract.", "")
            for key, hint in hints.items()
        }

    typed = ["Message", "ChatOptions", "Usage", "ChatResult", "TextChunk", "ToolCallChunk", "DoneChunk"]
    for name in [*typed, "StructuredOutput", "Tool", "NamedTool", "ToolCall"]:
        assert shape(getattr(kit, name)) == shape(getattr(contract, name)), name
        assert getattr(kit, name).__required_keys__ == getattr(contract, name).__required_keys__, name
    for name in ["StopReason", "Role", "Effort"]:
        assert getattr(kit, name).__args__ == getattr(contract, name).__args__, name


def test_sse_parser_copes_with_crlf_comments_multiline_and_any_chunking() -> None:
    kit = module(ROOT / "labs" / "07" / "solution" / "chatkit.py", "chapter07_chatkit")
    text = ": keep-alive\r\nevent: a\r\ndata: one\r\ndata: two\r\n\r\ndata: [DONE]\n\n"
    for size in [1, 2, 5, len(text)]:
        pieces = [text[i : i + size] for i in range(0, len(text), size)]
        assert list(kit.parse_sse(pieces)) == [
            {"event": "a", "data": "one\ntwo"},
            {"event": None, "data": "[DONE]"},
        ]


def test_cli_chat_streams_a_recorded_reply_offline() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "labs" / "07" / "chat.py"), "openai", "--solution"],
        input="hi\n/quit\n",
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    assert "EXAMPLE" in result.stdout
    assert "model> Pinning a model ID keeps behaviour stable" in result.stdout
    assert "[stop · 17 in · 52 out]" in result.stdout
