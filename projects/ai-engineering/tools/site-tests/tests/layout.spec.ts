import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { pages } from "./pages";

const STUB = "chapters/05-sampling-and-the-context-window.html";
const NARROW = { width: 375, height: 812 };
const WIDE = { width: 1280, height: 800 };

const bodyBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

// Field Notebook surfaces, read from the owned token source so the test cannot
// drift from the contract value (the book used to paint white / near-black).
const TOKENS = readFileSync(
  fileURLToPath(new URL("../../../../../shared/tokens.css", import.meta.url)),
  "utf8",
);
const PAPER_HEXES = [...new Set(
  [...TOKENS.matchAll(/--paper:\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => m[1].toLowerCase()),
)];
if (PAPER_HEXES.length < 2) throw new Error(`expected light and dark --paper tokens, got ${PAPER_HEXES}`);
const paperRgb = (hex: string) =>
  `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
const LIGHT_PAPER = paperRgb(PAPER_HEXES[0]);
const DARK_PAPER = paperRgb(PAPER_HEXES[1]);

test.describe("narrow screens", () => {
  test.use({ viewport: NARROW });

  test("no horizontal scroll at 375px", async ({ page }) => {
    test.setTimeout(180_000);
    // Every page, including M6–M14 chapters, projects, appendices and capstone.
    for (const path of pages()) {
      await page.goto(path);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(innerWidth);
    }
  });

  // Until the web fonts arrive, the text is drawn in the wider "JetBrains Mono Fallback"
  // (shared/fonts.css). The longest chip in the book is on this page; its bold font is not preloaded.
  test("a long chip does not widen the page while its font loads", async ({ page }) => {
    await page.route("**/jetbrains-mono-latin-700-normal.woff2", (route) => route.abort());
    await page.goto("projects/i-fine-tune.html");
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });

  test("bar and open drawer controls are >= 44px on phone chrome pages", async ({ page }) => {
    for (const path of ["index.html", STUB, "map.html", "run-the-code.html"]) {
      await page.goto(path);
      await page.locator(".zi-bar-menu").click();
      const small = await page.evaluate((selector) => {
        const found: string[] = [];
        for (const el of document.querySelectorAll(`header.zi-bar ${selector}, #zi-drawer ${selector}`)) {
          if (!el.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true })) continue;
          const box = el.getBoundingClientRect();
          if (box.width < 43.5 || box.height < 43.5) {
            found.push(`${Math.round(box.width)}x${Math.round(box.height)} ${el.outerHTML.slice(0, 70)}`);
          }
        }
        return found;
      }, "a, button, summary, select, label:has(input)");
      expect(small, `${path} has small controls in the bar or open drawer`).toEqual([]);
    }
  });

  test("the site drawer has five books and focus handling", async ({ page }) => {
    await page.goto(STUB);
    const menu = page.locator(".zi-bar-menu");
    const drawer = page.locator("#zi-drawer");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toHaveAttribute("aria-controls", "zi-drawer");
    await expect(drawer).toBeHidden();

    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(drawer).toBeVisible();
    await expect(drawer.locator(".zi-drawer-books a[data-book]")).toHaveCount(5);
    await expect(drawer.locator(".zi-booklinks a")).toHaveCount(8); // incl. Open in Codespaces

    await expect(drawer.locator(".zi-drawer-books a[data-book='ai-engineering']")).toHaveAttribute("aria-current", "page");
    await expect.poll(() =>
      page.evaluate(() => document.querySelector("#zi-drawer")!.contains(document.activeElement)),
    ).toBe(true);

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();

    // The close button works too.
    await menu.click();
    await drawer.locator("[data-zi-drawer-close]").click();
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();
  });
});

// U3 finding 1: the Codespaces label wrapped inside its 44px icon at tablet
// widths, adding 3px of horizontal scroll to every AI page.
test.describe("tablet widths", () => {
  for (const width of [768, 1024]) {
    test(`no horizontal scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["index.html", STUB, "map.html", "run-the-code.html"]) {
        await page.goto(path);
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(scrollWidth, `${path} scrolls sideways at ${width}px`).toBe(clientWidth);
      }
    });
  }
});

// Controls the 44 px rule covers. Exempt, under the WCAG 2.5.8 inline exception: links inside prose, that is
// `p a` (which covers `li > p a`) and any link whose parent element also holds running text of its own,
// such as `li > strong + text + a`. Also exempt: the skip link, which is off screen until focused.
// Checkboxes and radios are not listed because their 44 px labels are the targets.
const CONTROLS = [
  "a",
  "button",
  "summary",
  "select",
  "label:has(input)",
  'input:not([type="checkbox"], [type="radio"], [type="hidden"])',
].join(", ");

test.describe("touch targets on narrow screens", () => {
  test.use({ viewport: NARROW });

  for (const path of pages()) {
    test(`links, selects and buttons are >= 44px on ${path}`, async ({ page }) => {
      await page.goto(path);
      const small = await page.evaluate((selector) => {
        const found: string[] = [];
        for (const el of document.querySelectorAll(selector)) {
          if (el.closest("p") || el.matches(".skip-link")) continue;
          // SHELL §5: compact on-page rows are 24px (36px on phones) by design.
          if (el.closest(".zi-onpage")) continue;
          // .zi-letterbar is styled by shared/components.css (SHELL, round 2 merge).
          if (el.closest(".zi-letterbar")) continue;
          const inlineInText =
            el.localName === "a" &&
            [...(el.parentNode?.childNodes ?? [])].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
          if (inlineInText) continue;
          // Skip what the reader cannot see, such as the links inside the closed contents list.
          if (!el.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true })) continue;
          const box = el.getBoundingClientRect();
          if (box.width < 43.5 || box.height < 43.5) {
            found.push(`${Math.round(box.width)}x${Math.round(box.height)} ${el.outerHTML.slice(0, 70)}`);
          }
        }
        return found;
      }, CONTROLS);
      expect(small).toEqual([]);
    });
  }
});

for (const viewport of [WIDE, NARROW]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test("touch targets >= 44px on phones (40px desktop search pill)", async ({ page }) => {
      // The contract requires 44px phone targets; the centred desktop pill is
      // 40px tall by design in the shared bar.
      const minimum = viewport.width < 720 ? 44 : 40;
      for (const path of ["index.html", "run-the-code.html", STUB]) {
        await page.goto(path);
        // Do not filter the locator by visibility: the floating back-to-top
        // button toggles `visibility` as the page scripts run, so a filtered
        // nth(i) can point at a different element after count() and time out
        // in boundingBox(). Resolve by fixed index, then check each element.
        const targets = page.locator("button, .lang-switch button, summary, .button");
        const count = await targets.count();
        let checked = 0;
        for (let i = 0; i < count; i++) {
          const target = targets.nth(i);
          if (!(await target.isVisible())) continue;
          checked++;
          const box = await target.boundingBox();
          const name = `${path}: ${await target.evaluate((el) => el.outerHTML.slice(0, 80))}`;
          // Half a pixel of slack for sub-pixel layout (Firefox reports 43.99999).
          expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(minimum - 0.5);
          expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(minimum - 0.5);
        }
        expect(checked, `${path} has no visible buttons`).toBeGreaterThan(0);
      }
    });
  });
}

test.describe("dark colour scheme", () => {
  test.use({ colorScheme: "dark" });

  test("dark tokens applied", async ({ page }) => {
    await page.goto("index.html");
    expect(await bodyBackground(page)).toBe(DARK_PAPER);
  });

  test("data-theme=light overrides a dark system preference", async ({ page }) => {
    await page.goto("index.html");
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    expect(await bodyBackground(page)).toBe(LIGHT_PAPER);
  });
});

test.describe("light colour scheme", () => {
  test.use({ colorScheme: "light" });

  test("light tokens applied", async ({ page }) => {
    await page.goto("index.html");
    expect(await bodyBackground(page)).toBe(LIGHT_PAPER);
  });

  test("data-theme=dark overrides a light system preference", async ({ page }) => {
    await page.goto("index.html");
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    expect(await bodyBackground(page)).toBe(DARK_PAPER);
  });
});

test("only the chosen code language shows", async ({ page }) => {
  await page.goto(STUB);
  await page.evaluate(() => {
    document.querySelector("main")!.insertAdjacentHTML(
      "beforeend",
      '<p id="only-ts" data-lang-only="ts">TS</p><p id="only-py" data-lang-only="py">PY</p>',
    );
  });
  const ts = page.locator("#only-ts");
  const py = page.locator("#only-py");
  // Without a chosen language (no JavaScript) both versions show.
  await page.evaluate(() => document.documentElement.removeAttribute("data-code-lang"));
  await expect(ts).toBeVisible();
  await expect(py).toBeVisible();
  await page.evaluate(() => document.documentElement.setAttribute("data-code-lang", "ts"));
  await expect(ts).toBeVisible();
  await expect(py).toBeHidden();
  await page.evaluate(() => document.documentElement.setAttribute("data-code-lang", "py"));
  await expect(ts).toBeHidden();
  await expect(py).toBeVisible();
});

test.skip("sr-only text is visually hidden but present (no stub items in the published book)", async ({ page }) => {
  await page.goto(STUB);
  const box = await page.locator(".sr-only").first().boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(1);
  expect(box?.height ?? 0).toBeLessThanOrEqual(1);
});

test("skip link is visible on focus", async ({ page, browserName }) => {
  // Safari's Tab key skips links unless the OS "full keyboard access" setting is on.
  test.skip(browserName === "webkit", "WebKit does not Tab to links by default");
  await page.goto(STUB);
  const skip = page.locator(".skip-link");
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
});

test.describe("wide screens", () => {
  test.use({ viewport: WIDE });

  test("there is no side-by-side lesson tree; the menu is the only panel", async ({ page }) => {
    await page.goto(STUB);
    const layout = await page.evaluate(() => ({
      side: document.querySelectorAll(".zi-side, .zi-shell").length,
      menu: document.querySelectorAll("#zi-drawer").length,
      mainPosition: getComputedStyle(document.querySelector("main")!).position,
    }));
    expect(layout.side).toBe(0);
    expect(layout.menu).toBe(1);
    expect(layout.mainPosition).toBe("static");
    // Opening the menu never pushes the reader's column sideways.
    const before = await page.locator("main").boundingBox();
    await page.locator(".zi-bar-menu").click();
    await expect(page.locator("#zi-drawer")).toBeVisible();
    const after = await page.locator("main").boundingBox();
    expect(after!.x).toBe(before!.x);
    await page.keyboard.press("Escape");
  });

  test("the position strip stays inside the open menu", async ({ page }) => {
    await page.goto("chapters/05-sampling-and-the-context-window.html");
    await page.locator(".zi-bar-menu").click();
    await expect(page.locator("#zi-drawer")).toBeVisible();
    const box = await page.evaluate(() => {
      const scroll = document.querySelector("#zi-drawer .zi-side-scroll")!.getBoundingClientRect();
      const foot = document.querySelector("#zi-drawer .zi-side-pos")!.getBoundingClientRect();
      const drawer = document.querySelector("#zi-drawer")!.getBoundingClientRect();
      return { scrollBottom: scroll.bottom, footBottom: foot.bottom, footTop: foot.top, drawerBottom: drawer.bottom };
    });
    expect(box.footTop, "the footer overlaps the scroll row").toBeGreaterThanOrEqual(box.scrollBottom - 1);
    expect(box.footBottom, "the footer is clipped").toBeLessThanOrEqual(box.drawerBottom + 1);
  });

  test("reading column is capped and centred", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto(STUB);
    const widths = await page.evaluate(() => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const h1 = document.querySelector("main h1")!.getBoundingClientRect();
      const m = document.querySelector("main")!.getBoundingClientRect();
      return { h1: h1.width / rem, main: m.width / rem, left: m.left, right: window.innerWidth - m.right };
    });
    expect(widths.h1).toBeLessThanOrEqual(46);
    expect(widths.main).toBeLessThanOrEqual(96.5);
    expect(Math.abs(widths.left - widths.right)).toBeLessThanOrEqual(1);
  });
});

test.describe("motion", () => {
  test("controls animate by default", async ({ page }) => {
    await page.goto("index.html");
    const duration = await page.locator(".actions .btn").first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(duration).not.toBe("0s");
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });

    test("no transitions", async ({ page }) => {
      await page.goto("index.html");
      const durations = await page.evaluate(() =>
        [...document.querySelectorAll("a, button, summary, .skip-link")].map((el) => getComputedStyle(el).transitionDuration),
      );
      expect(durations.filter((d) => d.split(",").some((part) => Number.parseFloat(part) > 0.01))).toEqual([]);
    });
  });
});
