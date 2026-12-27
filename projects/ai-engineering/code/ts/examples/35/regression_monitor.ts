// Chapter 35: alerting on a model regression with SLO burn rates.
//
// SLO: 99% of answers are good over 30 days. A bad answer is an HTTP error OR
// an HTTP 200 answer that failed the online checks (schema invalid, empty, a
// refusal on a question that must be answered). The burn rate of a window is
// its bad rate divided by the 1% budget. The rules are the multiwindow,
// multi-burn-rate rules of Google's SRE workbook (chapter 5): page when the
// 1 h and 5 min burn rates are both above 14.4, or the 6 h and 30 min rates
// above 6; ticket when the 3 day and 6 h rates are above 1.
//
// Four simulated days, 20 requests a minute, badness decided by a hash so both
// tracks see the same traffic. Regression A: 30% bad, all HTTP 200, for three
// hours. Regression B: 2.5% more bad from day 2. A monitor that only counts
// HTTP errors watches the same traffic. EXAMPLE data. The Python twin,
// regression_monitor.py, prints the same.

const SLO_BUDGET = 0.01;
const PER_MINUTE = 20;
const MINUTES = 4 * 24 * 60;
const RULES: [string, number, number, number][] = [
  ["page", 60, 5, 14.4],
  ["page", 360, 30, 6],
  ["ticket", 4320, 360, 1],
];

export function fnv1a(text: string): number {
  let h = 2166136261;
  for (const byte of new TextEncoder().encode(text))
    h = Math.imul(h ^ byte, 16777619) >>> 0;
  return h;
}

const two = (n: number) => String(n).padStart(2, "0");
export const clock = (minute: number) => {
  const day = Math.floor(minute / 1440);
  const rest = minute % 1440;
  return `day ${day} ${two(Math.floor(rest / 60))}:${two(rest % 60)}`;
};

/** Per minute: [all bad answers, HTTP errors only]. extraBad is [start, end, per 10,000]. */
export function traffic(
  extraBad: [number, number, number][],
): [number[], number[]] {
  const bad: number[] = [];
  const http: number[] = [];
  for (let m = 0; m < MINUTES; m++) {
    let quality = 20;
    for (const [start, end, rate] of extraBad)
      if (start <= m && m < end) quality += rate;
    let b = 0;
    let h = 0;
    for (let r = 0; r < PER_MINUTE; r++) {
      const x = fnv1a(`${m}-${r}`) % 10000;
      if (x < 10) {
        b += 1; // 0.1% transport errors, always
        h += 1;
      } else if (x < 10 + quality) b += 1; // HTTP 200, failed the online checks
    }
    bad.push(b);
    http.push(h);
  }
  return [bad, http];
}

function monitor(name: string, bad: number[], startOfTrouble: number[]): void {
  const prefix = [0];
  for (const b of bad) prefix.push(prefix[prefix.length - 1] + b);
  const burn = (end: number, window: number) => {
    const begin = Math.max(0, end - window);
    return (
      (prefix[end] - prefix[begin]) / ((end - begin) * PER_MINUTE) / SLO_BUDGET
    );
  };
  console.log(`-- ${name}`);
  for (const [severity, longW, shortW, threshold] of RULES) {
    let firedAt: number | null = null;
    for (let end = longW; end <= MINUTES; end++) {
      if (burn(end, longW) > threshold && burn(end, shortW) > threshold) {
        firedAt = end;
        break;
      }
    }
    const label =
      longW < 1440
        ? `${severity} (${longW / 60}h/${shortW}m > ${threshold})`
        : `${severity} (3d/6h > ${threshold})`;
    if (firedAt === null) {
      console.log(`  ${label.padEnd(26)} never fired`);
      continue;
    }
    const fired = firedAt;
    const earlier = startOfTrouble.filter((s) => s < fired);
    let after =
      earlier.length > 0
        ? `, ${fired - Math.max(...earlier)} min after the regression began`
        : "";
    if (fired === longW) after = ", the first minute with a full window";
    console.log(`  ${label.padEnd(26)} fired at ${clock(fired)}${after}`);
  }
  console.log(
    `  burn rate over the last 6 h of the run: ${burn(MINUTES, 360).toFixed(2)}`,
  );
}

function main(): void {
  console.log(
    "=== Chapter 35: burn-rate alerts on a model regression (EXAMPLE traffic) ===",
  );
  const aStart = 1440 + 360;
  const aEnd = aStart + 180;
  const bStart = 2 * 1440;
  console.log(
    `regression A: ${clock(aStart)} to ${clock(aEnd)}, 30% of answers bad, all HTTP 200`,
  );
  console.log(`regression B: from ${clock(bStart)}, 2.5% more answers bad`);
  const [bad, http] = traffic([
    [aStart, aEnd, 3000],
    [bStart, MINUTES, 250],
  ]);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  console.log(
    `requests: ${MINUTES * PER_MINUTE}; bad: ${sum(bad)}; HTTP errors: ${sum(http)}`,
  );
  monitor("all bad answers (errors and failed online checks)", bad, [
    aStart,
    bStart,
  ]);
  monitor("HTTP errors only", http, [aStart, bStart]);
}

main();
