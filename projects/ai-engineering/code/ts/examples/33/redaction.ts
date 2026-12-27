/**
 * Chapter 33: redact personal data before it is logged, embedded or sent to a provider.
 *
 * Patterns find what has a shape (keys, emails, card numbers, SSNs, phone numbers);
 * checksums and rules throw out look-alikes; an HMAC turns each value into a stable
 * pseudonym; and a small labelled set measures what the patterns miss. Runs offline
 * and prints the same lines as redaction.py.
 */
import { createHmac } from "node:crypto";

// #region detect
export interface Finding {
  type: string;
  value: string;
}

/** Luhn checksum: card numbers pass it, most other 13-19 digit numbers do not. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

/** US SSN rules: area 000, 666 and 900-999, group 00 and serial 0000 are never issued. */
export function ssnValid(ssn: string): boolean {
  const [area, group, serial] = ssn.split("-");
  return (
    area !== "000" &&
    area !== "666" &&
    area[0] !== "9" &&
    group !== "00" &&
    serial !== "0000"
  );
}

// Order matters: keys and cards are replaced before the phone pattern can see their digits.
const PATTERNS: [string, RegExp, (v: string) => boolean][] = [
  [
    "API_KEY",
    /\b(?:sk-(?:live|test|proj)-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{36}|AKIA[0-9A-Z]{16})\b/g,
    () => true,
  ],
  ["EMAIL", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, () => true],
  [
    "CARD",
    /\b\d(?:[ -]?\d){12,18}\b/g,
    (v) => luhnValid(v.replace(/[ -]/g, "")),
  ],
  ["SSN", /\b\d{3}-\d{2}-\d{4}\b/g, ssnValid],
  [
    "PHONE",
    /(?:\+\d{1,3}[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g,
    () => true,
  ],
];

export function detect(
  text: string,
  tag: (f: Finding) => string = (f) => `<${f.type}>`,
): {
  text: string;
  findings: Finding[];
} {
  const findings: Finding[] = [];
  let out = text;
  for (const [type, pattern, valid] of PATTERNS) {
    out = out.replace(pattern, (value) => {
      if (!valid(value)) return value;
      const f = { type, value };
      findings.push(f);
      return tag(f);
    });
  }
  return { text: out, findings };
}
// #endregion detect

// #region pseudonymise
/** A stable pseudonym: the same value and key always give the same tag; the value is not stored. */
export function pseudonym(key: string, f: Finding): string {
  const mac = createHmac("sha256", key)
    .update(`${f.type}:${f.value.toLowerCase()}`)
    .digest("hex");
  return `<${f.type}_${mac.slice(0, 6)}>`;
}
// #endregion pseudonymise

// #region measure
interface Labelled {
  text: string;
  expected: Finding[];
}

export const LABELLED: Labelled[] = [
  {
    text: "Hi, I'm Priya Natarajan, priya.n@acme.example, card 4111 1111 1111 1111.",
    expected: [
      { type: "NAME", value: "Priya Natarajan" },
      { type: "EMAIL", value: "priya.n@acme.example" },
      { type: "CARD", value: "4111 1111 1111 1111" },
    ],
  },
  {
    text: "Call me on 415-555-0132 about order 4000123412341234.",
    expected: [{ type: "PHONE", value: "415-555-0132" }],
  },
  {
    text: "My SSN is 219-09-9999, ship to 14 Harbour Road, Leith.",
    expected: [
      { type: "SSN", value: "219-09-9999" },
      { type: "ADDRESS", value: "14 Harbour Road, Leith" },
    ],
  },
  {
    text: "Tom Okafor here (tom@okafor.example); test key sk-test-abcdefghijklmnop1234.",
    expected: [
      { type: "NAME", value: "Tom Okafor" },
      { type: "EMAIL", value: "tom@okafor.example" },
      { type: "API_KEY", value: "sk-test-abcdefghijklmnop1234" },
    ],
  },
  {
    text: "Invoice ref 555-010-2000 is wrong. Ask Mei Chen at 9 Elm Street.",
    expected: [
      { type: "NAME", value: "Mei Chen" },
      { type: "ADDRESS", value: "9 Elm Street" },
    ],
  },
];

export function measure(): string[] {
  const types = ["API_KEY", "EMAIL", "CARD", "SSN", "PHONE", "NAME", "ADDRESS"];
  const stats = new Map(types.map((t) => [t, { tp: 0, fp: 0, fn: 0 }]));
  for (const item of LABELLED) {
    const found = detect(item.text).findings;
    const key = (f: Finding) => `${f.type}|${f.value}`;
    const want = new Set(item.expected.map(key));
    const got = new Set(found.map(key));
    for (const f of found) {
      const s = stats.get(f.type);
      if (!s) continue;
      if (want.has(key(f))) s.tp++;
      else s.fp++;
    }
    for (const f of item.expected) {
      const s = stats.get(f.type);
      if (s && !got.has(key(f))) s.fn++;
    }
  }
  const fmt = (n: number, d: number) =>
    d === 0 ? "  -  " : (n / d).toFixed(2).padStart(5);
  return types.map((t) => {
    const s = stats.get(t) ?? { tp: 0, fp: 0, fn: 0 };
    return `${t.padEnd(8)} found ${s.tp} of ${s.tp + s.fn}, false alarms ${s.fp}  precision ${fmt(s.tp, s.tp + s.fp)}  recall ${fmt(s.tp, s.tp + s.fn)}`;
  });
}
// #endregion measure

function detectDemo(): string[] {
  const text =
    "From dana@acme.example: card 4111 1111 1111 1111 (order 4000 1234 1234 1235), " +
    "SSN 219-09-9999 not 000-12-3456, phone +1 415-555-0132, key sk-live-99384719283746192837.";
  const r = detect(text);
  return [
    `raw:      ${text}`,
    `redacted: ${r.text}`,
    `findings: ${r.findings.map((f) => f.type).join(", ")}`,
  ];
}

function pseudonymDemo(): string[] {
  const key = "kestrel-log-key-2026-12"; // a real key lives in a secret store and is rotated
  const tag = (f: Finding) => pseudonym(key, f);
  const a = detect("dana@acme.example says the export failed.", tag).text;
  const b = detect(
    "Follow-up from DANA@acme.example: still failing.",
    tag,
  ).text;
  const c = detect("dana@acme.example says the export failed.", (f) =>
    pseudonym("next-key", f),
  ).text;
  return [
    `ticket 1:          ${a}`,
    `ticket 2:          ${b}`,
    `after key rotation: ${c}`,
  ];
}

const SECTIONS: Record<string, [string, () => string[]]> = {
  detect: ["Detect and redact, with checksums", detectDemo],
  pseudonymise: ["Stable pseudonyms instead of blanks", pseudonymDemo],
  measure: ["What the patterns miss, measured on 5 labelled messages", measure],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SECTIONS);
  wanted.forEach((key, i) => {
    const [title, demo] = SECTIONS[key];
    console.log(`${i ? "\n" : ""}== ${title} ==`);
    for (const line of demo()) console.log(line);
  });
}
