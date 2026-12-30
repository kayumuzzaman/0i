/**
 * Chapter 25: check a vision model's extraction against the page it came from.
 *
 *   node examples/25/grounding.ts
 *
 * EXAMPLE data, written for this book: a Kestrel supplier invoice scanned at
 * 150 dpi (1240x1754 px), the words an OCR engine found on it with their
 * pixel boxes, and the JSON a vision model might return for it, with boxes in
 * Gemini's box_2d convention ([ymin, xmin, ymax, xmax], 0 to 1000). No image
 * is read and no model is called; the checks are what you run on a real reply.
 */

type Box = [number, number, number, number]; // ymin, xmin, ymax, xmax

// #region fixture
const PAGE = { width: 1240, height: 1754 };

/** OCR words: text and pixel box [left, top, right, bottom]. */
const OCR: [string, number, number, number, number][] = [
  ["Invoice", 868, 140, 980, 172],
  ["KS-2026-0412", 990, 140, 1180, 172],
  ["Northwind", 80, 140, 230, 176],
  ["Hosting", 238, 140, 352, 176],
  ["Ltd", 360, 140, 410, 176],
  ["Due", 868, 196, 920, 224],
  ["2027-01-15", 930, 196, 1090, 224],
  ["Compute", 80, 620, 210, 650],
  ["hours", 218, 620, 300, 650],
  ["912.00", 1040, 620, 1160, 650],
  ["Storage", 80, 670, 200, 700],
  ["158.40", 1040, 670, 1160, 700],
  ["Subtotal", 820, 1180, 960, 1212],
  ["1,070.40", 1020, 1180, 1160, 1212],
  ["VAT", 820, 1230, 880, 1262],
  ["20%", 888, 1230, 940, 1262],
  ["214.08", 1040, 1230, 1160, 1262],
  ["Total", 820, 1290, 900, 1326],
  ["EUR", 930, 1290, 1000, 1326],
  ["1,284.48", 1010, 1290, 1160, 1326],
];

/** What the model said. Two of these fields have a problem; the checks find them. */
const EXTRACTION: { field: string; value: string; box_2d: Box }[] = [
  {
    field: "invoice_number",
    value: "KS-2026-0412",
    box_2d: [79, 797, 98, 952],
  },
  {
    field: "vendor",
    value: "Northwind Hosting Ltd",
    box_2d: [79, 64, 101, 331],
  },
  { field: "due_date", value: "2027-01-15", box_2d: [111, 748, 128, 879] },
  { field: "total", value: "1,070.40", box_2d: [672, 661, 692, 936] },
  { field: "vat", value: "214.08", box_2d: [700, 838, 1040, 936] },
];
const LINE_ITEMS = ["Compute", "Storage"]; // the first word of each line
// #endregion fixture

// #region checks
/** box_2d to pixels: divide by 1000, scale y by the height and x by the width. */
export function toPixels([ymin, xmin, ymax, xmax]: Box, page = PAGE): Box {
  return [ymin, xmin, ymax, xmax].map((v, i) =>
    Math.round((v / 1000) * (i % 2 === 0 ? page.height : page.width)),
  ) as Box;
}

export function boxProblem([ymin, xmin, ymax, xmax]: Box): string | null {
  if ([ymin, xmin, ymax, xmax].some((v) => v < 0 || v > 1000))
    return "outside 0-1000";
  if (ymin >= ymax || xmin >= xmax) return "empty or inverted";
  return null;
}

/** The OCR words whose centre falls inside a pixel box, in reading order. */
export function wordsIn([top, left, bottom, right]: Box): string[] {
  return OCR.filter(([, l, t, r, b]) => {
    const [cx, cy] = [(l + r) / 2, (t + b) / 2];
    return cx >= left && cx <= right && cy >= top && cy <= bottom;
  }).map(([text]) => text);
}

/** The amount printed on the line that has this label: the line's last OCR word. */
export function amountFor(label: string): string {
  const [, , top, , bottom] = OCR.find(([text]) => text === label)!;
  const line = OCR.filter(([, , t, , b]) => {
    const middle = (t + b) / 2;
    return middle >= top && middle <= bottom;
  });
  return line.at(-1)![0];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]/g, "");
const money = (s: string) => Math.round(Number(s.replace(/,/g, "")) * 100); // integer cents
const eur = (cents: number) => (cents / 100).toFixed(2);
// #endregion checks

// #region main
function main(): void {
  console.log(
    `page ${PAGE.width}x${PAGE.height} px; ${OCR.length} OCR words; ${EXTRACTION.length} extracted fields\n`,
  );
  const review: string[] = [];
  for (const { field, value, box_2d } of EXTRACTION) {
    const problem = boxProblem(box_2d);
    if (problem) {
      console.log(
        `${field.padEnd(15)} box ${JSON.stringify(box_2d)}: ${problem} -> review`,
      );
      review.push(field);
      continue;
    }
    const px = toPixels(box_2d);
    const seen = wordsIn(px).join(" ");
    const grounded = norm(seen).includes(norm(value));
    console.log(
      `${field.padEnd(15)} px ${JSON.stringify(px)} OCR "${seen}" claims "${value}" -> ${grounded ? "grounded" : "NOT grounded, review"}`,
    );
    if (!grounded) review.push(field);
  }

  console.log("\narithmetic, from the OCR words, not from the model:");
  const lines = LINE_ITEMS.reduce((sum, v) => sum + money(amountFor(v)), 0);
  const subtotal = money(amountFor("Subtotal"));
  const vat = money(amountFor("VAT"));
  const printed = money(amountFor("Total"));
  console.log(
    `line items ${eur(lines)} = subtotal ${eur(subtotal)}: ${lines === subtotal}`,
  );
  console.log(
    `subtotal + VAT ${eur(subtotal + vat)} = printed total ${eur(printed)}: ${subtotal + vat === printed}`,
  );
  const claimed = money(EXTRACTION.find((f) => f.field === "total")!.value);
  console.log(
    `model's total ${eur(claimed)} = printed total: ${claimed === printed}`,
  );
  // Grounded is not the same as right: the box held a real number, the wrong one.
  if (claimed !== printed) review.push("total");

  console.log(
    `\nauto-accept ${EXTRACTION.length - review.length} fields; send to a person: ${review.join(", ")}`,
  );
}
// #endregion main

if (import.meta.url === `file://${process.argv[1]}`) main();
