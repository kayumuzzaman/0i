/**
 * Lab 12, checkpoint 4: finding the planted anomaly in the incident data.
 *
 * TODO: embed every incident's `incidentText`, find their centroid, and
 * score each one against it with the shared retrieval layer's `anomalyScore`.
 */

export type AnomalyReport = {
  id: string;
  distance: number;
  isAnomaly: boolean;
  plantedAnomaly: boolean;
};

/** Every incident, scored against the centroid of all 24 incidents' vectors. */
export function detectAnomalies(threshold = 0.25): AnomalyReport[] {
  void threshold;
  // TODO: replace this with a real anomaly detector.
  return [];
}
