/**
 * Exercise 32.1 Solution: Spotlighting Context Sanitizer.
 */

export function spotlightContext(input: string): string {
  const escaped = input
    .replace(/<\/untrusted_content>/gi, "[ESCAPED_CLOSE]")
    .replace(/<untrusted_content>/gi, "[ESCAPED_OPEN]");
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
  // Ensure no unescaped closing tags remain inside the boundary
  return !/<\/untrusted_content>/i.test(inner);
}
