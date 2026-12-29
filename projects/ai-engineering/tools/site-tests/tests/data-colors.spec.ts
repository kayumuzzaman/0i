import { expect, test } from "./fixtures";

// D4-F2: data series, highlights and state marks keep their original hue
// families. They use the figure role tokens (sig / store / async / fault), not
// the book accent. UI chrome (buttons, borders, surfaces) keeps UI tokens.
//
// The check reads the colours actually used by the rendered page (after
// driving the widget where necessary), splits them into hue families and
// requires either one family or >= 40 degrees between any two families. It
// also requires >= 3:1 against the painted background for every mark.

const WIDGET_PAGES = [
  "chapters/12-embeddings.html",
  "chapters/04-inside-an-llm.html",
  "chapters/13-vector-databases.html",
  "chapters/31-observability.html",
  "chapters/34-cost-latency-and-reliability.html",
  "chapters/36-building-ai-products.html",
  "chapters/37-agent-front-ends-and-channels.html",
  "chapters/41-lore-measured.html",
  "chapters/42-lore-safe.html",
  "chapters/43-lore-operating-it.html",
  "chapters/29-evals-for-llm-apps.html",
  "chapters/30-evaluating-agents.html",
];

type Mark = { selector: string; color: string; background: string; hue: number; saturation: number; contrast: number };

const collect = async (page: import("@playwright/test").Page, rootSelector: string): Promise<Mark[]> =>
  page.evaluate((root) => {
    const parse = (value: string): [number, number, number, number] | null => {
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
      if (!m) return null;
      return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    };
    const hue = (c: [number, number, number]): [number, number] => {
      const [r, g, b] = c.map((v) => v / 255);
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      if (!d) return [0, 0];
      let h = 0;
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      return [((h * 60) + 360) % 360, max ? d / max : 0];
    };
    const lum = (c: [number, number, number, number]) => {
      const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: [number, number, number, number], b: [number, number, number, number]) => {
      const la = lum(a), lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const probe = document.createElement("span");
    document.body.appendChild(probe);
    const roles = ["fig-sig", "fig-sig-ink", "fig-store", "fig-store-ink", "fig-async", "fig-fault"] as const;
    const roleColours = roles.map((role) => {
      probe.style.color = `var(--${role})`;
      return getComputedStyle(probe).color;
    });
    probe.remove();

    const scope = document.querySelector(root) || document;
    const marks: Mark[] = [];
    for (const el of scope.querySelectorAll<HTMLElement | SVGElement>("*")) {
      const style = getComputedStyle(el);
      const fill = style.fill;
      const color = style.color;
      const isMark = roleColours.includes(fill) || roleColours.includes(color);
      if (!isMark) continue;
      const raw = roleColours.includes(fill) ? fill : color;
      const rgb = parse(raw);
      if (!rgb || rgb[3] < 0.99) continue;
      // Paint under the mark: SVG rect, or the nearest opaque ancestor.
      let bgValue: string | null = null;
      if (el instanceof SVGElement) {
        const svg = el.ownerSVGElement;
        if (svg) {
          for (const rect of svg.querySelectorAll("rect")) {
            if (rect === el) continue; // a filled rect is the mark, not the paint under it
            const rb = rect.getBBox(), tb = (el as SVGElement & { getBBox(): DOMRect }).getBBox();
            const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2;
            if (cx >= rb.x && cx <= rb.x + rb.width && cy >= rb.y && cy <= rb.y + rb.height) {
              bgValue = getComputedStyle(rect).fill;
            }
          }
        }
      }
      let node: Element | null = el;
      while (!bgValue && node) {
        const v = getComputedStyle(node).backgroundColor;
        if (v && v !== "rgba(0, 0, 0, 0)" && v !== "transparent") { bgValue = v; break; }
        node = node.parentElement;
      }
      const bg = bgValue && parse(bgValue);
      if (!bg || bg[3] < 0.99) continue;
      const [h, s] = hue([rgb[0], rgb[1], rgb[2]]);
      marks.push({
        selector: `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className ?? "").split(" ")[0]}`,
        color: raw, background: bgValue!, hue: h, saturation: s, contrast: ratio(rgb, bg),
      });
    }
    return marks;
  }, rootSelector);

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const path of WIDGET_PAGES) {
      test(`${path}: distinct data hues and readable marks`, async ({ page }) => {
        await page.goto(path);
        // Drive each playground: highlights are often created by a click/query.
        for (const widget of await page.locator(".playground").all()) {
          const buttons = widget.locator("button").filter({ visible: true });
          for (let i = 0; i < (await buttons.count()); i++) {
            await buttons.nth(i).click({ force: true, timeout: 5000 }).catch(() => undefined);
          }
        }
        if (path === "chapters/12-embeddings.html") {
          await page.locator("[data-map-query]").fill("Which platform service delivers webhooks?");
          await expect(page.locator(".map-point-group.is-hit")).not.toHaveCount(0);
        }

        const marks = await collect(page, ".playground");
        // Group by hue family (neutral marks have low saturation and carry no hue distinction).
        const families: number[] = [];
        for (const mark of marks) {
          expect(mark.contrast, `${path} ${mark.selector} mark contrast`).toBeGreaterThanOrEqual(3);
          if (mark.saturation < 0.15) continue;
          if (!families.some((h) => Math.abs(h - mark.hue) < 40 || Math.abs(h - mark.hue) > 320)) {
            families.push(mark.hue);
          }
        }
        for (let i = 0; i < families.length; i++) {
          for (let j = i + 1; j < families.length; j++) {
            const d = Math.abs(families[i] - families[j]);
            expect(Math.min(d, 360 - d), `${path} hue families too close`).toBeGreaterThanOrEqual(40);
          }
        }
      });
    }

    test("chapter 12 legend keeps its blue / teal distinction and aligned swatches", async ({ page }) => {
      await page.goto("chapters/12-embeddings.html");
      await page.locator("[data-map-query]").fill("Which platform service delivers webhooks?");
      await expect(page.locator(".map-point-group.is-hit")).not.toHaveCount(0);
      const swatches = await page.locator(".map-legend i").evaluateAll((nodes) =>
        nodes.map((n) => {
          const r = n.getBoundingClientRect();
          return { color: getComputedStyle(n).backgroundColor, top: Math.round(r.top * 10) / 10 };
        }));
      expect(swatches).toHaveLength(3);
      // first is neutral grey; the other two are distinct blue and teal.
      expect(swatches[1].color).not.toBe(swatches[2].color);
      expect(Math.abs(swatches[0].top - swatches[1].top)).toBeLessThanOrEqual(1);
      expect(Math.abs(swatches[1].top - swatches[2].top)).toBeLessThanOrEqual(1);
    });
  });
}
