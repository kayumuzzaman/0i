/**
 * Exercise 42.1 Solution: PII Token Scrubber
 */

export class PiiTokenScrubber {
  scrub(text: string): string {
    let out = text;
    // Phone numbers: (123) 456-7890 or 123-456-7890 or 123.456.7890
    out = out.replace(
      /\(?\b\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
      "<REDACTED_PHONE>",
    );
    // SSN: 123-45-6789
    out = out.replace(/\b\d{3}-\d{2}-\d{4}\b/g, "<REDACTED_SSN>");
    return out;
  }
}
