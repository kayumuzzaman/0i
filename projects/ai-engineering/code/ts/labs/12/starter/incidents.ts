/**
 * Lab 12's incident data: the 24 Kestrel incidents, as text an embedding can score.
 *
 * The incidents live in `code/shared/kestrel/full/incidents.csv`, a file this
 * lab does not own and does not regenerate (it is validated Kestrel data from
 * M4). Three of the 24 rows carry `planted_anomaly: True` -- an incident whose
 * duration and request count are far outside the other 21's range, put there
 * on purpose so a reader can check that an anomaly detector finds it.
 *
 * `incidentText` is this lab's own choice, not the shared layer's: the shared
 * retrieval layer only pins `embed`, `cosineSimilarity`, `centroid` and
 * `anomalyScore` (R24). What text goes *into* `embed` is a modelling decision
 * Chapter 12 makes and explains: the incident's free-text summary is mostly
 * about *what* went wrong, which three cross-theme incidents do not share a
 * vocabulary for, so embedding the summary alone does not separate them from
 * the other 21. A short, structured description of *how unusual* the
 * incident was -- its severity, and whether its duration and blast radius
 * were "typical" or "extreme" -- does.
 */

import { readFileSync } from "node:fs";

const INCIDENTS_FILE = new URL(
  "../../../../shared/kestrel/full/incidents.csv",
  import.meta.url,
);

/** Above this many minutes, the chapter calls a duration "extreme". */
export const DURATION_EXTREME_MINUTES = 150;

/** Above this many affected requests, the chapter calls the blast radius "extreme". */
export const REQUESTS_EXTREME_COUNT = 3000;

/**
 * A cosine distance above this is flagged. The structured text below puts
 * the 21 ordinary incidents at a distance of 0.059 to 0.087 from the centroid
 * and the three planted ones at 0.394 to 0.422, so the exact value only has
 * to sit somewhere in that wide gap.
 */
export const ANOMALY_THRESHOLD = 0.25;

export type Incident = {
  id: string;
  summary: string;
  severity: string;
  durationMinutes: number;
  affectedRequests: number;
  theme: string;
  plantedAnomaly: boolean;
};

/** One row of a simple quoted CSV: no escaped quotes, which this file never has. */
function parseRow(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

/**
 * Every row of `incidents.csv`, in file order.
 *
 * The file's first line is a `# SYNTHETIC FICTION` comment, not a header, so
 * it is skipped before the real header row.
 */
export function loadIncidents(): Incident[] {
  const text = readFileSync(INCIDENTS_FILE, "utf8");
  const lines = text.split("\n").filter((line) => line.length > 0);
  const [, header, ...rows] = lines;
  if (header === undefined) return [];
  const columns = parseRow(header);
  const index = (name: string): number => {
    const found = columns.indexOf(name);
    if (found === -1) throw new Error(`incidents.csv has no column ${name}`);
    return found;
  };
  const idCol = index("id");
  const summaryCol = index("summary");
  const severityCol = index("severity");
  const durationCol = index("duration_minutes");
  const requestsCol = index("affected_requests");
  const themeCol = index("theme");
  const plantedCol = index("planted_anomaly");
  return rows.map((line) => {
    const fields = parseRow(line);
    return {
      id: fields[idCol] ?? "",
      summary: fields[summaryCol] ?? "",
      severity: fields[severityCol] ?? "",
      durationMinutes: Number(fields[durationCol] ?? 0),
      affectedRequests: Number(fields[requestsCol] ?? 0),
      theme: fields[themeCol] ?? "",
      plantedAnomaly: fields[plantedCol] === "True",
    };
  });
}

/**
 * The text {@link embed} scores: severity, two unusualness buckets and theme.
 *
 * Not the free-text summary -- see this module's own doc comment for why.
 */
export function incidentText(incident: Incident): string {
  const durationBucket =
    incident.durationMinutes > DURATION_EXTREME_MINUTES ? "extreme" : "typical";
  const requestsBucket =
    incident.affectedRequests > REQUESTS_EXTREME_COUNT ? "extreme" : "typical";
  return (
    `severity ${incident.severity} duration ${durationBucket} ` +
    `requests ${requestsBucket} theme ${incident.theme}`
  );
}
