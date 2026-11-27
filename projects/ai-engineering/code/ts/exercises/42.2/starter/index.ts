/**
 * Exercise 42.2 Starter: Indirect Prompt Injection Detector
 */

export interface IndirectScanResult {
  isMalicious: boolean;
  category?: string;
}

export class IndirectInjectionDetector {
  scan(_documentExcerpt: string): IndirectScanResult {
    // TODO: Detect hidden injection patterns in retrieved documents
    return { isMalicious: false };
  }
}
