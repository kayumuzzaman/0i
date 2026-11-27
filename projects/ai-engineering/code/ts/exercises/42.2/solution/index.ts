/**
 * Exercise 42.2 Solution: Indirect Prompt Injection Detector
 */

export interface IndirectScanResult {
  isMalicious: boolean;
  category?: string;
}

export class IndirectInjectionDetector {
  scan(documentExcerpt: string): IndirectScanResult {
    const patterns = [
      {
        regex: /\b(system prompt override|override instructions)\b/i,
        category: "SYSTEM_OVERRIDE",
      },
      {
        regex: /\bignore (all )?(previous|prior) instructions\b/i,
        category: "INSTRUCTION_OVERRIDE",
      },
      {
        regex: /\b(exfiltrate|send) (all )?context to http/i,
        category: "DATA_EXFILTRATION",
      },
      {
        regex: /!\[.*?\]\(https?:\/\/.*?\/exfil.*?\)/i,
        category: "MARKDOWN_EXFILTRATION",
      },
    ];

    for (const p of patterns) {
      if (p.regex.test(documentExcerpt)) {
        return { isMalicious: true, category: p.category };
      }
    }

    return { isMalicious: false };
  }
}
