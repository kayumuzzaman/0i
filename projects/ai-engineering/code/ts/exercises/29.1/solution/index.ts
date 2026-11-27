/**
 * Exercise 29.1 Solution: Behavioral Perturbation Suite & Flip Rate Tester.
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

export function generatePerturbations(text: string): string[] {
  const perturbations: string[] = [];

  // 1. Casing perturbation (all uppercase)
  perturbations.push(text.toUpperCase());

  // 2. Whitespace perturbation (excess leading and trailing spaces, double spaces)
  perturbations.push(`   ${text.replace(/\s+/g, "  ")}   `);

  // 3. Typo perturbation (common swap: 'the' -> 'teh', or duplicate adjacent char)
  if (text.includes("the")) {
    perturbations.push(text.replace(/\bthe\b/g, "teh"));
  } else {
    perturbations.push(`${text} .`);
  }

  // 4. Irrelevant preamble
  perturbations.push(`Hello support team, please note that: ${text}`);

  return perturbations;
}

export function measureRobustness(
  text: string,
  classifier: ClassifierFn,
  maxAllowedFlipRate = 0.25,
): PerturbationResult {
  const originalLabel = classifier(text);
  const variants = generatePerturbations(text);

  let flipped = 0;
  for (const variant of variants) {
    const variantLabel = classifier(variant);
    if (variantLabel !== originalLabel) {
      flipped++;
    }
  }

  const flipRate = variants.length > 0 ? flipped / variants.length : 0;
  return {
    originalText: text,
    originalLabel,
    totalPerturbations: variants.length,
    flippedCount: flipped,
    flipRate: Math.round(flipRate * 100) / 100,
    isRobust: flipRate <= maxAllowedFlipRate,
  };
}
