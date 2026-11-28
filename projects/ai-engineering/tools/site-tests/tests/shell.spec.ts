import { expect, test } from "./fixtures";
import { pages } from "./pages";

// The page shell: one shared NAV5 bar, its ☰ menu (the only navigation panel),
// the lesson tree inside the menu and the theme toggle.
//
// Every page of the book has these, because the bar and menu are a machine-generated
// sync region (`<!-- sync:header -->`). A page that lost it would still render and still
// pass axe -- the reader would simply have no navigation and no way to change the theme.
// These tests make that a build failure rather than a silent regression. NAV5 removed the
// left panel: everything it held is in the menu, and no page may emit `.zi-side` again.

/** The pages of M4: the two chapters and the two projects. */
const M4_PAGES = [
  "chapters/10-prompt-engineering.html",
  "chapters/11-context-engineering-and-memory.html",
  "projects/a-chatbot.html",
  "projects/b-triage.html",
];

// Every page of the book has the shell. The sweep is the point: a page added later without a
// header fails here rather than in a reader's browser.
for (const path of pages()) {
  test(`${path} has the bar, the menu and the shell v3 contents`, async ({ page }) => {
    await page.goto(path);

    const bar = page.locator("header.zi-bar");
    await expect(bar, `${path} has no bar`).toHaveCount(1);
    await expect(bar).toHaveAttribute("data-zi-bar", "");
    // R3: no book-specific bar classes and no Codespaces button in the bar.
    await expect(bar).not.toHaveClass(/masthead|zi-top|book-link|brand-name/);
    await expect(bar.locator(".zi-bar-codespaces")).toHaveCount(0);
    await expect(bar.locator(".zi-bar-menu")).toHaveCount(1);
    await expect(bar.locator(".zi-bar-menu")).toHaveAttribute("aria-controls", "zi-drawer");
    await expect(bar.locator(".zi-bar-menu")).toHaveAttribute("aria-expanded", "false");

    const target = (sel: string) => bar.locator(sel).evaluate(
      (a, base) => new URL(a.getAttribute("href")!, base).pathname.replace(/index\.html$/, ""), page.url());
    expect(await target(".zi-brand")).toBe("/");
    expect(await target(".zi-bar-book")).toBe("/ai-engineering/");
    await expect(bar.locator(".zi-brand")).toHaveAttribute("aria-label", "0i — Zero Index, home");
    await expect(bar.locator(".zi-bar-book")).toHaveAttribute("aria-label", "AI Engineering — home");
    await expect(bar.locator(".zi-bar-book")).toHaveText("AI Engineering");

    await expect(bar.locator("button[data-zi-search]")).toHaveCount(1);
    await expect(bar.locator("button[data-zi-search]")).toHaveAttribute("aria-haspopup", "dialog");
    await expect(bar.locator("button[data-zi-search]")).toHaveAttribute("aria-label", /^Search AI Engineering…( Ctrl K| ⌘K)?$/);
    await expect(bar.locator(".zi-bar-search-text")).toHaveText("Search AI Engineering…");
    await expect(bar.locator(".zi-kbd")).toHaveText(/^(Ctrl K|⌘K)$/);

    // R5: the menu is the only navigation panel; the book block and contents
    // tree live here, in this order, with a styled separator between them.
    const drawer = page.locator("#zi-drawer");
    await expect(drawer).toHaveCount(1);
    await expect(drawer).toBeHidden();
    await expect(drawer.locator(".zi-drawer-books a[data-book]")).toHaveCount(5);
    await expect(drawer.locator(".zi-drawer-books a[data-book='ai-engineering']")).toHaveAttribute("aria-current", "page");
    await expect(drawer.locator("hr.zi-menu-sep")).toHaveCount(1);
    await expect(drawer.locator(".zi-side-head .zi-side-mark")).toHaveText("0i");
    await expect(drawer.locator(".zi-side-head .zi-side-name")).toHaveText("AI Engineering");
    await expect(drawer.locator(".zi-side-head .zi-side-count")).toHaveText("43 chapters");
    const booklinks = drawer.locator(".zi-booklinks");
    await expect(booklinks).toHaveAttribute("aria-label", "This book");
    await expect(booklinks.locator("a")).toHaveText([
      "Overview", "Contents", "How to read this book", "Run the code", "Glossary", "Map", "Capstone",
      "Open in Codespaces",
    ]);
    await expect(booklinks.locator("[data-ico]")).toHaveCount(8);
    const codespaces = booklinks.locator("a[aria-label='Open in Codespaces']");
    await expect(codespaces).toHaveAttribute("title", "Open in Codespaces");
    await expect(codespaces).toHaveAttribute(
      "href", "https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json");
    await expect(codespaces.locator("[data-ico='codespaces']")).toHaveCount(1);
    await expect(booklinks.locator("ul > li").last().locator("a")).toHaveAttribute("aria-label", "Open in Codespaces");
    await expect(drawer.locator(".zi-side-toc .zi-side-part")).not.toHaveCount(0);
    await expect(drawer.locator(".zi-side-toc a.zi-side-overview")).not.toHaveCount(0);
    await expect(drawer.locator(".zi-drawer-note")).toContainText("0i always opens the site home");
    await expect(drawer.locator(".zi-drawer-books")).not.toContainText(/static book|node book|page ·/);
    await expect(bar.locator(".zi-switch, .site-nav, .lang-switch, [data-set-lang]")).toHaveCount(0);

    // R1/D2: only the part holding the current page starts open.
    const openParts = drawer.locator("details.zi-side-part[open]");
    // The glossary is a "This book" page, so its menu starts fully collapsed.
    const inPart = /^(chapters|projects|parts|appendix)\//.test(path) && path !== "appendix/b-glossary.html" ? 1 : 0;
    await expect(openParts).toHaveCount(inPart);
    if (/^chapters\//.test(path)) {
      await expect(openParts.locator("a[aria-current='page']")).toHaveCount(1);
      const pos = drawer.locator(".zi-side-pos");
      await expect(pos).toHaveCount(1);
      await expect(pos.locator("b")).toHaveText(/^\d+$/);
    } else {
      await expect(drawer.locator(".zi-side-pos")).toHaveCount(0);
    }

    // R5: no .zi-shell grid and no left panel, including on run-the-code.html.
    await expect(page.locator("div.zi-shell, aside.zi-side")).toHaveCount(0);
    await expect(page.locator("body > main.zi-main#main")).toHaveCount(1);

    const toggle = bar.locator("button.theme-toggle");
    await expect(toggle, `${path} has no theme toggle`).toHaveCount(1);
    await expect(toggle).toHaveAttribute("data-zi-theme-toggle", "");
    await expect(toggle).toHaveAttribute("aria-label", /.theme/i);
    await expect(toggle.locator("[data-zi-theme-icon='moon']")).toHaveCount(1);
    await expect(toggle.locator("[data-zi-theme-icon='sun']")).toHaveCount(1);

    // SHELL §2: no #top anchor and no footer link row; zi.js injects the button.
    await expect(bar).not.toHaveAttribute("id", "top");
    const footer = page.locator("footer.zi-foot");
    await expect(footer.locator(".zi-foot-brand")).toHaveText(/0i \/ AI Engineering/);
    await expect(footer.locator(".zi-foot-tagline")).toHaveText("Every claim cited, every version stamped.");
    await expect(footer.locator(".zi-foot-facts")).toContainText("Facts last checked");
    await expect(footer.locator(".foot-nav, a.zi-totop")).toHaveCount(0);
    await expect(page.locator("button.zi-totop")).toHaveCount(1);
  });
}

test("the menu is the only navigation panel on every AI page", async ({ page }) => {
  // Visits every AI page in one test; slower engines need more than 30 s.
  test.setTimeout(180_000);
  for (const path of pages()) {
    await page.goto(path);
    await expect(page.locator("div.zi-shell, aside.zi-side"), `${path}: left panel`).toHaveCount(0);
    await expect(page.locator("body > main.zi-main#main"), `${path}: main`).toHaveCount(1);
    await expect(page.locator("body > nav#zi-drawer"), `${path}: menu`).toHaveCount(1);
  }
});

test("only a real destination is current in the This book list", async ({ page }) => {
  // Scope to the menu's group; the five-book list has its own current tile.
  const current = page.locator("#zi-drawer .zi-booklinks a[aria-current='page']");
  await page.goto("chapters/01-what-an-ai-engineer-does.html");
  await expect(current).toHaveCount(0);
  await expect(page.locator("#zi-drawer .zi-side-toc a[aria-current='page']")).toHaveCount(1);

  for (const path of ["chapters/05-sampling-and-the-context-window.html"]) {
    await page.goto(path);
    await expect(current).toHaveCount(0);
  }
  for (const [path, label] of [["index.html", "Overview"], ["about.html", "How to read this book"],
                                ["run-the-code.html", "Run the code"],
                                ["map.html", "Map"], ["capstone.html", "Capstone"],
                                ["appendix/b-glossary.html", "Glossary"]] as const) {
    await page.goto(path);
    await expect(current).toHaveText([label]);
  }
});

test("chapter head uses the shell v3 title row and compact contents", async ({ page }) => {
  await page.goto("chapters/04-inside-an-llm.html");
  await expect(page.locator("main .zi-crumbs")).toHaveText(
    "AI Engineering / Part I · How LLMs work / Chapter 4 of 43");
  await expect(page.locator("main .zi-chapter-pos")).toHaveText("Chapter 4 of 43");
  await expect(page.locator("main .zi-title-row h1")).toHaveText("Inside an LLM");
  await expect(page.locator("main button.zi-listen")).toHaveCount(1);
  await expect(page.locator("main button.zi-listen")).toHaveAttribute(
    "title", "Uses your browser's voice when available; code and interactive controls are not narrated.");
  await expect(page.locator("main .zi-chips .zi-chip")).not.toHaveCount(0);
  await expect(page.locator("main .zi-chips .zi-chip[title]")).toHaveText(/ h total$/);
  await expect(page.locator("main .zi-onpage")).toHaveCount(1);
  await expect(page.locator("main .chapter-on-page, main #listen-status")).toHaveCount(0);
});

test("the eyebrow has the full column above the title row (O1)", async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("chapters/10-prompt-engineering.html");
    const box = await page.evaluate(() => {
      const crumbs = document.querySelector("main .zi-crumbs")!.getBoundingClientRect();
      const title = document.querySelector("main .zi-title-row")!.getBoundingClientRect();
      const prose = document.querySelector("main section")!.getBoundingClientRect();
      return { crumbW: crumbs.width, proseW: prose.width, bottom: crumbs.bottom, titleTop: title.top,
               lines: Math.round(crumbs.height / parseFloat(getComputedStyle(document.querySelector("main .zi-crumbs")!).lineHeight)) };
    });
    expect(box.crumbW, `${width}: eyebrow does not use the column`).toBeGreaterThanOrEqual(box.proseW - 1);
    expect(box.bottom, `${width}: eyebrow is not above the title row`).toBeLessThanOrEqual(box.titleTop);
    expect(box.lines, `${width}: eyebrow wraps mid-phrase`).toBe(1);
  }
});

test("roadmap group labels sit on their own bold line above the chips (R2)", async ({ page }) => {
  await page.goto("chapters/10-prompt-engineering.html");
  const groups = page.locator(".zi-topic-chips .zi-topic-group");
  expect(await groups.count()).toBeGreaterThan(1);
  for (let i = 0; i < await groups.count(); i++) {
    const group = groups.nth(i);
    const label = group.locator(".zi-topic-label");
    await expect(label).toHaveCSS("font-weight", "700");
    const chips = group.locator(".zi-topic-chip");
    if (await chips.count() === 0) continue;
    const labelBox = await label.boundingBox();
    const chipBox = await chips.first().boundingBox();
    expect(labelBox, `group ${i}: label has no box`).not.toBeNull();
    expect(chipBox, `group ${i}: first chip has no box`).not.toBeNull();
    expect(chipBox!.y, `group ${i}: chip is not below its label`).toBeGreaterThanOrEqual(labelBox!.y + labelBox!.height - 1);
  }
});

test("the glossary has no Listen control", async ({ page }) => {
  await page.goto("appendix/b-glossary.html");
  await expect(page.locator("button.zi-listen, button.zi-listen")).toHaveCount(0);
  await expect(page.locator(".zi-letterbar a").first()).toBeVisible();
});

test("the phone bar shows menu, 0i, search and theme in one row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("chapters/05-sampling-and-the-context-window.html");
  const info = await page.evaluate(() => {
    const bar = document.querySelector("header.zi-bar")!;
    const ids = [".zi-bar-menu", ".zi-brand", "[data-zi-search]", ".theme-toggle"];
    const boxes = ids.map((sel) => {
      const el = bar.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      return { sel, top: r.top, height: r.height, visible: getComputedStyle(el).display !== "none" };
    });
    return { height: bar.getBoundingClientRect().height, boxes };
  });
  expect(info.height).toBeLessThanOrEqual(56);
  for (const box of info.boxes) {
    expect(box.visible, `${box.sel} is hidden`).toBe(true);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const tops = info.boxes.map((b) => b.top);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(8);
  // Book name and Codespaces move into the menu rather than disappearing.
  await page.locator(".zi-bar-menu").click();
  await expect(page.locator("#zi-drawer .zi-drawer-books a[data-book='ai-engineering']")).toHaveCount(1);
  await expect(page.locator("#zi-drawer .zi-booklinks a[aria-label='Open in Codespaces']")).toHaveCount(1);
});

for (const path of M4_PAGES) {
  test(`${path} switches between the TypeScript and the Python code`, async ({ page }) => {
    await page.goto(path);

    const ts = page.locator('main pre[data-lang-only="ts"]').first();
    const py = page.locator('main pre[data-lang-only="py"]').first();
    if ((await ts.count()) === 0 && (await py.count()) === 0) {
      // The page has no language-specific region, so there is nothing to switch.
      return;
    }
    await expect(ts, `${path} has no TypeScript region`).toHaveCount(1);
    await expect(py, `${path} has no Python region`).toHaveCount(1);

    // With JavaScript on, exactly one of the two is visible at a time.
    await expect(ts).toBeVisible();
    await expect(py).toBeHidden();

    // UI2: the language is chosen in each code group's tablist.
    const pythonTab = page.locator('.zi-code [role="tab"][data-lang="py"]').first();
    const tsTab = page.locator('.zi-code [role="tab"][data-lang="ts"]').first();
    await pythonTab.click();
    await expect(py).toBeVisible();
    await expect(ts).toBeHidden();
    await expect(pythonTab).toHaveAttribute("aria-selected", "true");
    await expect(tsTab).toHaveAttribute("aria-selected", "false");

    // And clicking TypeScript swaps them back.
    await tsTab.click();
    await expect(ts).toBeVisible();
    await expect(py).toBeHidden();

    // The choice is persisted in aieb:v1.lang and survives navigation.
    await pythonTab.click();
    await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
    const lang = await page.evaluate(() => JSON.parse(localStorage.getItem("aieb:v1") ?? "{}").lang);
    expect(lang).toBe("py");
    await page.goto("index.html");
    await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
    await page.goto(path);
    await expect(page.locator('main pre[data-lang-only="py"]').first()).toBeVisible();
  });

  test(`${path} toggles the theme`, async ({ page }) => {
    await page.goto(path);
    const before = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    await page.locator("button.theme-toggle").click();
    const after = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    expect(after, "the theme toggle did not change the theme").not.toBe(before);
    expect(["light", "dark"]).toContain(after);
  });
}

// The chapters of M4 must have the code panels marked so the switch can hide them. Without the
// `data-lang-only` markers the switch has nothing to switch and both languages show at once.
test("Chapter 11 marks its code regions so only one language shows at a time", async ({ page }) => {
  await page.goto("chapters/11-context-engineering-and-memory.html");
  const regions = await page.locator('main [data-lang-only]').evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-lang-only")),
  );
  expect(regions.length, "Chapter 11 has no language-specific regions").toBeGreaterThan(0);
  expect(regions.every((lang) => lang === "ts" || lang === "py")).toBe(true);
  expect(regions.filter((lang) => lang === "ts").length).toBeGreaterThan(0);
  expect(regions.filter((lang) => lang === "py").length).toBeGreaterThan(0);
});
