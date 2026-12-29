// Chapter 36: measuring value with a controlled test and a guardrail.
//
// Kestrel splits its support agents' tickets by a hash of the ticket's
// customer: arm A works as before, arm B gets the copilot's drafts. After four
// weeks the team reads the primary metric (resolved within 24 hours, with a
// two-proportion z-test and a 95% interval), a guardrail (reopened within 7
// days) and the sample the test needed.
//
// The counts are EXAMPLE data. The normal distribution uses the Abramowitz and
// Stegun 7.1.26 approximation of erf (error below 1.5e-7), written out so both
// tracks print the same digits. The Python twin, value_test.py, prints the same.

export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export const normalCdf = (z: number) => 0.5 * (1 + erf(z / Math.sqrt(2)));

/** Return [difference, z, two-sided p, 95% interval half-width]. */
export function twoProportion(
  aHits: number,
  aN: number,
  bHits: number,
  bN: number,
): [number, number, number, number] {
  const pa = aHits / aN;
  const pb = bHits / bN;
  const pooled = (aHits + bHits) / (aN + bN);
  const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / aN + 1 / bN));
  const z = (pb - pa) / sePooled;
  const p = 2 * (1 - normalCdf(Math.abs(z)));
  const se = Math.sqrt((pa * (1 - pa)) / aN + (pb * (1 - pb)) / bN);
  return [pb - pa, z, p, 1.96 * se];
}

/** Tickets per arm to detect p1 -> p2 at 5% two-sided and 80% power. */
export function perArm(
  p1: number,
  p2: number,
  zAlpha = 1.96,
  zBeta = 0.8416,
): number {
  const n =
    ((zAlpha + zBeta) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (p2 - p1) ** 2;
  return Math.ceil(n);
}

const signed = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x).toFixed(1)}`;

function report(name: string, a: [number, number], b: [number, number]): void {
  const [diff, z, p, half] = twoProportion(a[0], a[1], b[0], b[1]);
  console.log(
    `${name}: A ${a[0]}/${a[1]} = ${(a[0] / a[1]).toFixed(3)}, B ${b[0]}/${b[1]} = ${(b[0] / b[1]).toFixed(3)}; ` +
      `B - A = ${signed(diff * 100)} points (95% interval ${signed((diff - half) * 100)} to ${signed((diff + half) * 100)}), ` +
      `z = ${z.toFixed(2)}, p = ${p.toFixed(4)}`,
  );
}

function main(): void {
  console.log(
    "=== Chapter 36: did the copilot add value? (EXAMPLE counts, 4 weeks) ===",
  );
  report("resolved within 24 h", [1560, 2400], [1680, 2400]);
  report("reopened within 7 days", [78, 1560], [118, 1680]);
  console.log("-- reading it");
  console.log("primary metric: up, and unlikely to be chance");
  console.log(
    "guardrail: reopens rose too; read the reopened tickets before you call it a win",
  );
  console.log("-- the sample the test needed (5% two-sided, 80% power)");
  for (const [p1, p2] of [
    [0.65, 0.7],
    [0.65, 0.67],
    [0.65, 0.655],
  ]) {
    console.log(
      `detect ${p1.toFixed(3)} -> ${p2.toFixed(3)}: ${perArm(p1, p2).toLocaleString("en-US")} tickets per arm`,
    );
  }
  console.log(
    "-- the first week alone (novelty: agents try the new tool on easy tickets)",
  );
  report("week 1 resolved within 24 h", [390, 600], [444, 600]);
}

main();
