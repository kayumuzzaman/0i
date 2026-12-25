/**
 * Exercise 32.1 Solution: Spotlighting Context Sanitizer.
 */

export function spotlightContext(input: string): string {
  // Every < and >: a search for the exact tag misses "</untrusted_content >".
  const escaped = input.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<untrusted_content>\n${escaped}\n</untrusted_content>`;
}

export function validateContextFence(fenced: string): boolean {
  if (
    !fenced.startsWith("<untrusted_content>\n") ||
    !fenced.endsWith("\n</untrusted_content>")
  ) {
    return false;
  }
  const inner = fenced.slice(
    "<untrusted_content>\n".length,
    -"\n</untrusted_content>".length,
  );
  // Without a < or a > inside, no spelling of the closing tag can be there.
  return !/[<>]/.test(inner);
}
