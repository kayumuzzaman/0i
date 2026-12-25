/**
 * Exercise 33.1 Solution: PII Masking Filter
 */

export class PiiMasker {
  mask(text: string): string {
    let result = text;
    // API Keys
    result = result.replace(
      /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g,
      "<REDACTED_API_KEY>",
    );
    // SSN
    result = result.replace(/\b\d{3}-\d{2}-\d{4}\b/g, "<REDACTED_SSN>");
    // Phone
    result = result.replace(
      /\b(?:\+?1[-. ]?)?\(?([0-9]{3})\)?[-. ]?([0-9]{3})[-. ]?([0-9]{4})\b/g,
      "<REDACTED_PHONE>",
    );
    // Email
    result = result.replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
      "<REDACTED_EMAIL>",
    );
    return result;
  }
}
