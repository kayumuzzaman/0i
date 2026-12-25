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
  constructor(readonly allowedImageHosts: string[] = []) {}

  scrubPii(_input: string): PiiScrubResult {
    // TODO: Scrub emails, SSNs and API keys (sk-..., and GitHub's ghp_... and
    // github_pat_...) into <REDACTED_EMAIL>, <REDACTED_SSN> and <REDACTED_API_KEY>
    return { cleanedText: "", piiCount: 0 };
  }

  scanPromptInjection(_text: string): SecurityScanResult {
    // TODO: Detect instruction overrides, system resets, and prompt exfiltration
    return { safe: false };
  }

  deliverAnswerWithCache(
    _tenantId: string,
    _accessGroups: string[],
    _query: string,
    _retrievedChunks: string[],
    _generateAnswer: () => string,
  ): CachedDeliveryResult {
    // TODO: Scan the query and every retrieved chunk. Cache by tenant, sorted
    // access groups and normalized query. Scrub PII, and hold back answers with
    // images from hosts outside allowedImageHosts.
    return {
      delivered: false,
      answer: "Not implemented",
      source: "HELD_BACK",
    };
  }
}
