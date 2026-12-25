/**
 * Exercise 32.1 Starter: Spotlighting Context Sanitizer.
 */

export function spotlightContext(input: string): string {
  // TODO: Wrap in <untrusted_content> and escape every < and > in the input
  return input;
}

export function validateContextFence(_fenced: string): boolean {
  // TODO: Validate strict outer boundaries and that no < or > is left inside
  return false;
}
