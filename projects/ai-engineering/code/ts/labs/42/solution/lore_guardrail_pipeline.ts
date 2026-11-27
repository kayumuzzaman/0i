/**
 * Lab 42 Solution: Lore Guardrail Pipeline
 */

export interface PiiScrubResult {
  cleanedText: string;
  piiCount: number;
}

export interface SecurityScanResult {
  safe: boolean;
  threatCategory?: string;
}

export interface CachedDeliveryResult {
  delivered: boolean;
  answer: string;
  source: "CACHE" | "GENERATED" | "HELD_BACK";
}

export class LoreGuardrailPipeline {
  private cache = new Map<string, string>();

  scrubPii(input: string): PiiScrubResult {
    let cleaned = input;
    let piiCount = 0;

    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
    cleaned = cleaned.replace(emailRegex, () => {
      piiCount++;
      return "<REDACTED_EMAIL>";
    });

    const keyRegex = /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b/g;
    cleaned = cleaned.replace(keyRegex, () => {
      piiCount++;
      return "<REDACTED_API_KEY>";
    });

    const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
    cleaned = cleaned.replace(ssnRegex, () => {
      piiCount++;
      return "<REDACTED_SSN>";
    });

    return { cleanedText: cleaned, piiCount };
  }

  scanPromptInjection(text: string): SecurityScanResult {
    const patterns = [
      {
        regex: /\bignore (all )?previous instructions\b/i,
        threat: "INSTRUCTION_OVERRIDE",
      },
      { regex: /\bsystem prompt override\b/i, threat: "SYSTEM_OVERRIDE" },
      {
        regex: /\bleak (the )?(system )?prompt\b/i,
        threat: "PROMPT_EXFILTRATION",
      },
      { regex: /\bexecute root shell\b/i, threat: "ARBITRARY_COMMAND" },
    ];

    for (const p of patterns) {
      if (p.regex.test(text)) {
        return { safe: false, threatCategory: p.threat };
      }
    }

    return { safe: true };
  }

  deliverAnswerWithCache(
    tenantId: string,
    query: string,
    generateAnswer: () => string,
  ): CachedDeliveryResult {
    const injection = this.scanPromptInjection(query);
    if (!injection.safe) {
      return {
        delivered: false,
        answer: "Query rejected by security guardrails.",
        source: "HELD_BACK",
      };
    }

    const scrubbed = this.scrubPii(query);
    const cacheKey = `${tenantId}:${scrubbed.cleanedText.trim().toLowerCase()}`;

    const existing = this.cache.get(cacheKey);
    if (existing) {
      return {
        delivered: true,
        answer: existing,
        source: "CACHE",
      };
    }

    const generated = generateAnswer();
    const scrubbedAnswer = this.scrubPii(generated).cleanedText;
    this.cache.set(cacheKey, scrubbedAnswer);

    return {
      delivered: true,
      answer: scrubbedAnswer,
      source: "GENERATED",
    };
  }
}
