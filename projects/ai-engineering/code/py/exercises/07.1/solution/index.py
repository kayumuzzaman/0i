import sys
from collections.abc import Callable, Iterable, Iterator


def buffer_lines(pieces: Iterable[str]) -> Iterator[str]:
    """The streaming chat prints every text piece the moment it arrives. That suits a
    terminal, but a log file or a chat channel wants whole lines.

    `buffer_lines` holds text back until a line is complete.
    - Yield each complete line once, including its "\\n".
    - When the stream ends, yield any leftover text without a newline (if there is any).
    - Never yield an empty string, and never change or drop a character.

    Example: pieces "Hel", "lo\\nWor", "ld\\n", "!" yield "Hello\\n", "World\\n", "!".
    """
    pending = ""
    for piece in pieces:
        pending += piece
        while (end := pending.find("\n")) != -1:
            yield pending[: end + 1]
            pending = pending[end + 1 :]
    if pending:
        yield pending


def print_stream(
    pieces: Iterable[str], write: Callable[[str], object] = sys.stdout.write
) -> None:
    """Print a stream through buffer_lines; `write` defaults to standard output."""
    for text in buffer_lines(pieces):
        write(text)
