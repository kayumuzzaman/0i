/**
 * Exercise 31.3 Solution: Sliding-Window Semantic Drift Detector.
 */

export interface DriftReport {
  windowDistance: number;
  alert: boolean;
  message: string;
}

export function detectWindowDrift(
  baselineCentroid: number[],
  currentWindowVectors: number[][],
  threshold = 0.2,
): DriftReport {
  if (currentWindowVectors.length === 0) {
    return {
      windowDistance: 0.0,
      alert: false,
      message: "Window empty, no drift.",
    };
  }

  const dim = baselineCentroid.length;
  // Compute centroid of current window
  const windowCentroid = new Array<number>(dim).fill(0);
  for (const vec of currentWindowVectors) {
    for (let i = 0; i < dim; i++) {
      windowCentroid[i] += vec[i] || 0;
    }
  }
  for (let i = 0; i < dim; i++) {
    windowCentroid[i] /= currentWindowVectors.length;
  }

  // Compute cosine distance
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < dim; i++) {
    dot += baselineCentroid[i] * windowCentroid[i];
    normA += baselineCentroid[i] * baselineCentroid[i];
    normB += windowCentroid[i] * windowCentroid[i];
  }

  let distance = 1.0;
  if (normA > 0 && normB > 0) {
    const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
    distance = Math.max(0, 1.0 - sim);
  }

  const windowDistance = Number(distance.toFixed(4));
  const alert = windowDistance > threshold;

  return {
    windowDistance,
    alert,
    message: alert
      ? `Semantic drift ${windowDistance} exceeds threshold ${threshold}.`
      : `Semantic drift ${windowDistance} within nominal bounds.`,
  };
}
