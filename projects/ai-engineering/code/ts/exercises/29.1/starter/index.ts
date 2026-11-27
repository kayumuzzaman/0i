/**
 * Exercise 29.1 Starter: Behavioral Perturbation Suite & Flip Rate Tester.
 */

export type ClassifierFn = (
  text: string,
) => "incident" | "feature_request" | "general_inquiry";

export interface PerturbationResult {
  originalText: string;
  originalLabel: string;
  totalPerturbations: number;
  flippedCount: number;
  flipRate: number;
  isRobust: boolean;
}

export function generatePerturbations(_text: string): string[] {
  // TODO: Return variations with casing, whitespace, typos, and preamble
  return [];
}

export function measureRobustness(
  text: string,
  classifier: ClassifierFn,
  _maxAllowedFlipRate = 0.25,
): PerturbationResult {
  // TODO: Compute flip rate across perturbations
  return {
    originalText: text,
    originalLabel: classifier(text),
    totalPerturbations: 0,
    flippedCount: 0,
    flipRate: 0,
    isRobust: false,
  };
}
