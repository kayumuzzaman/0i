/**
 * Lab 42 Starter: Lore Guardrail Pipeline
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
  scrubPii(_input: string): PiiScrubResult {
    // TODO: Scrub emails, API keys, and SSNs
    return { cleanedText: "", piiCount: 0 };
  }

  scanPromptInjection(_text: string): SecurityScanResult {
    // TODO: Detect instruction overrides, system resets, and prompt exfiltration
    return { safe: false };
  }

  deliverAnswerWithCache(
    _tenantId: string,
    _query: string,
    _generateAnswer: () => string,
  ): CachedDeliveryResult {
    // TODO: Enforce injection checks, scrub PII, check cache, hold back unsafe answers
    return {
      delivered: false,
      answer: "Not implemented",
      source: "HELD_BACK",
    };
  }
}
