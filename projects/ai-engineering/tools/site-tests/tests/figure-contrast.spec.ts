import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { pages } from "./pages";

// Colours now come from two stylesheets: the book's own aliases and the shared
// Field Notebook tokens linked before it. Inline HTML uses both, so both must
// be in the "defined" set.
const CSS = [
  readFileSync(new URL("../../../assets/css/book.css", import.meta.url), "utf8"),
  readFileSync(new URL("../../../../shared/tokens.css", import.meta.url), "utf8"),
].join("\n");
const DEFINED_TOKENS = new Set(
  [...CSS.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
);

// Axe reports SVG text contrast as "incomplete", so it cannot catch figures that
// render black-on-black. This sweep computes it directly, and also fails when a
// page references a custom property that book.css never defines (S-I9).
for (const colorScheme of ["light", "dark"] as const) {
  test(`every figure text has AA contrast and every var() token exists (${colorScheme})`, async ({ page }) => {
    test.setTimeout(180_000);
    for (const path of pages()) {
      await page.goto(path);
      await page.evaluate((scheme) => document.documentElement.setAttribute("data-theme", scheme), colorScheme);
      const html = await page.content();
      const used = new Set([...html.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]));
      const missing = [...used].filter((token) => !DEFINED_TOKENS.has(token));
      expect(missing, `${path}: undefined CSS tokens`).toEqual([]);

      const low = await page.evaluate(() => {
        const parse = (value: string): [number, number, number, number] | null => {
          const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
          if (rgb) {
            return [+rgb[1], +rgb[2], +rgb[3], rgb[4] === undefined ? 1 : +rgb[4]];
          }
          const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
          if (!hex) return null;
          const h = hex[1];
          if (h.length === 3 || h.length === 4) {
            return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1];
          }
          return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
        };
        const lum = (c: [number, number, number, number]) => {
          const f = (v: number) => {
            const x = v / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
        };
        const ratio = (a: [number, number, number, number], b: [number, number, number, number]) => {
          const la = lum(a), lb = lum(b);
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        };
        const found: string[] = [];
        for (const text of document.querySelectorAll("main figure svg text")) {
          const fill = parse(getComputedStyle(text).fill);
          if (!fill || fill[3] < 0.99) continue;
          const box = text.getBBox();
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          const svg = text.ownerSVGElement;
          if (!svg) continue;

          // A painted circle/ellipse/polygon/path is the real background there;
          // the rect-based model does not apply.
          let overShape = false;
          for (const shape of svg.querySelectorAll("circle,ellipse,polygon,path")) {
            const f = getComputedStyle(shape).fill;
            if (f === "none" || f === "rgba(0, 0, 0, 0)") continue;
            const sb = shape.getBBox();
            if (cx >= sb.x && cx <= sb.x + sb.width && cy >= sb.y && cy <= sb.y + sb.height) overShape = true;
          }
          if (overShape) continue;

          let background: string | null = null;
          for (const rect of svg.querySelectorAll("rect")) {
            const rb = rect.getBBox();
            if (cx >= rb.x && cx <= rb.x + rb.width && cy >= rb.y && cy <= rb.y + rb.height) {
              background = getComputedStyle(rect).fill;
            }
          }
          if (!background) {
            let el: HTMLElement | SVGElement | null = svg;
            while (el) {
              const c = getComputedStyle(el).backgroundColor;
              if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
                background = c;
                break;
              }
              el = el.parentElement;
            }
          }
          if (!background) continue;
          const bg = parse(background);
          if (!bg || bg[3] < 0.99) continue;
          const value = ratio(fill, bg);
          if (value < 4.5) {
            found.push(
              `${text.closest("figure")?.id || "figure"}: "${(text.textContent || "").trim().slice(0, 40)}" ${value.toFixed(2)}:1 (${fill.slice(0, 3).join(",")} on ${bg.slice(0, 3).join(",")})`,
            );
          }
        }
        return found;
      });
      expect(low, `${path} SVG text contrast`).toEqual([]);
    }
  });
}

// Playgrounds that colour their results after a click were invisible to the
// initial-state axe sweep (S-I3). Re-scan after driving every button.
for (const [path, playground, output] of [
  ["chapters/33-privacy-governance-and-compliance.html", "#privacy-audit-explorer", "#privacy-audit-display"],
  ["chapters/42-lore-safe.html", "#lore-safety-guardrails", "#safety-results-panel"],
  ["chapters/43-lore-operating-it.html", "#lore-operations-canary", "#canary-status-panel"],
] as const) {
  test(`post-interaction axe: ${path}`, async ({ page }) => {
    await page.goto(path);
    const buttons = page.locator(`${playground} button`).filter({ visible: true });
    for (let i = 0; i < (await buttons.count()); i++) {
      await buttons.nth(i).click({ force: true, timeout: 5000 });
    }
    await expect(page.locator(output)).not.toBeEmpty();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });
}
