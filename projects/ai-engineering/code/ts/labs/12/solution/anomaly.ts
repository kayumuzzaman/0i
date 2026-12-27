/**
 * Lab 12, checkpoint 4: finding the planted anomaly in the incident data.
 *
 * Again, no private copy (R24): `embed`, `centroid` and `anomalyScore` come
 * from `code/ts/shared/retrieval`.
 */

import {
  anomalyScore,
  centroid,
  embed,
} from "../../../shared/retrieval/index.ts";
import { incidentText, loadIncidents } from "./incidents.ts";

export type AnomalyReport = {
  id: string;
  distance: number;
  isAnomaly: boolean;
  plantedAnomaly: boolean;
};

/**
 * Every incident, scored against the centroid of all 24 incidents' vectors.
 *
 * The embedding is {@link incidentText}'s structured description, not the
 * free-text summary -- see `incidents.ts`'s own doc comment. A reader can
 * lower `threshold` to see ordinary incidents start to get flagged too, and
 * raise it to see the three planted ones stop being flagged.
 */
export function detectAnomalies(threshold = 0.25): AnomalyReport[] {
  const incidents = loadIncidents();
  const vectors = incidents.map((incident) => embed(incidentText(incident)));
  const middle = centroid(vectors);
  return incidents.map((incident, index) => {
    const vector = vectors[index];
    const scored = anomalyScore(vector ?? [], middle, threshold);
    return {
      id: incident.id,
      distance: scored.distance,
      isAnomaly: scored.isAnomaly,
      plantedAnomaly: incident.plantedAnomaly,
    };
  });
}
