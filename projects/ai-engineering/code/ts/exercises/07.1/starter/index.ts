/**
 * The streaming chat prints every text piece the moment it arrives. That suits a
 * terminal, but a log file or a chat channel wants whole lines.
 *
 * YOUR CHANGE: make `bufferLines` hold text back until a line is complete.
 * - Yield each complete line once, including its "\n".
 * - When the stream ends, yield any leftover text without a newline (if there is any).
 * - Never yield an empty string, and never change or drop a character.
 *
 * Example: pieces "Hel", "lo\nWor", "ld\n", "!" yield "Hello\n", "World\n", "!".
 */
export async function* bufferLines(
  pieces: AsyncIterable<string>,
): AsyncIterable<string> {
  for await (const piece of pieces) {
    if (piece) yield piece;
  }
}

/** Print a stream through bufferLines; `write` defaults to standard output. */
export async function printStream(
  pieces: AsyncIterable<string>,
  write: (text: string) => void = (text) => process.stdout.write(text),
): Promise<void> {
  for await (const text of bufferLines(pieces)) write(text);
}
