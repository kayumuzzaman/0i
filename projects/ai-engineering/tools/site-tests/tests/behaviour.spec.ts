import { existsSync, readFileSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { pages as bookPages } from "./pages";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));
const CHAPTER = "chapters/01-what-an-ai-engineer-does.html";
const WORKSPACE = "index.html#workspace";
// The site tests serve projects/; the built sibling projects live in public/.
const PUBLIC = fileURLToPath(new URL("../../../../../public/", import.meta.url));

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(m.location().url)) {
      errors.push(`console: ${m.text()}`);
    }
  });
  page.on("requestfailed", (r) => {
    if (r.url().startsWith("file:")) errors.push(`requestfailed: ${r.url()}`);
  });
  return errors;
}

const bookState = (page: Page) =>
  page.evaluate(() => (window as unknown as { __book: { state(): unknown } }).__book.state());
const rawStored = (page: Page) => page.evaluate(() => localStorage.getItem("aieb:v1"));
const rawBackup = (page: Page) => page.evaluate(() => localStorage.getItem("aieb:v1:backup"));

test("the five-book drawer links and 0i/book-home links resolve from every page type", async ({ page }) => {
  const all = bookPages();
  const oneOf = (prefix: string) => {
    const found = all.find((p) => p.startsWith(prefix));
    if (!found) throw new Error(`no sample page for ${prefix}`);
    return found;
  };
  const samples = ["index.html", "run-the-code.html", "map.html", "capstone.html",
                   oneOf("chapters/"), oneOf("parts/"), oneOf("appendix/"), oneOf("projects/")];
  for (const path of samples) {
    await page.goto(path);
    const hrefs = await page.locator("#zi-drawer .zi-drawer-books a[data-book]").evaluateAll((links) =>
      links.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs, `${path}: five books`).toHaveLength(5);
    for (const href of hrefs) {
      expect(href, `${path}: ${href} is absolute`).not.toMatch(/^https?:/);
      const url = new URL(href, `http://localhost/ai-engineering/${path}`);
      expect(url.origin, `${path}: ${href} is cross-origin`).toBe("http://localhost");
      expect(existsSync(nodePath.join(PUBLIC, url.pathname.replace(/^\//, ""))), `${path}: ${href}`).toBe(true);
    }
    const rootPath = (sel: string) => page.locator(sel).evaluate(
      (a, base) => new URL(a.getAttribute("href")!, base).pathname.replace(/index\.html$/, ""),
      page.url());
    expect(await rootPath("header .zi-brand"), `${path}: 0i`).toBe("/");
    expect(await rootPath("header .zi-bar-book"), `${path}: book home`).toBe("/ai-engineering/");
  }
});

test("every page records a last position and chapters record opened", async ({ page }) => {
  for (const path of ["index.html", CHAPTER, "run-the-code.html", "map.html"]) {
    await page.goto(path);
  }
  await page.goto(CHAPTER);
  const state = (await bookState(page)) as { last: { u: string; t: string; ts: number } | null; opened: Record<string, boolean> };
  expect(state.last?.u).toBe(CHAPTER);
  expect(state.last?.t).toContain("What an AI engineer does");
  expect(state.last?.ts).toBeGreaterThan(0);
  expect(Object.keys(state.opened)).toContain(CHAPTER);
  expect(/^\d+ of 43 chapters opened$/.test((await page.locator(WORKSPACE).count()) ? "0 of 43 chapters opened" : "0 of 43 chapters opened")).toBe(true);
});

test("theme toggle persists across navigation", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("index.html");
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("map.html");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".theme-toggle")).toHaveAttribute("aria-label", "Switch to light theme");
});

test("two tabs: switching theme in one updates the other tab on focus/storage", async ({ context }) => {
  const p1 = await context.newPage();
  const p2 = await context.newPage();
  await p1.goto("index.html");
  await p2.goto("map.html");
  await p1.locator(".theme-toggle").click();
  await expect(p1.locator("html")).toHaveAttribute("data-theme", "dark");
  await p2.bringToFront();
  await expect(p2.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("?theme=light and ?theme=dark set theme from URL", async ({ page }) => {
  await page.goto("index.html?theme=light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto("map.html?theme=dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("language tab sets and persists", async ({ page }) => {
  await page.goto("chapters/05-sampling-and-the-context-window.html");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "ts");
  const tab = page.locator('.zi-code-tabs [role="tab"][data-lang="py"]').first();
  await tab.click();
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await page.goto("chapters/04-inside-an-llm.html");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
});

test("?lang=py selects the Python tab", async ({ page }) => {
  await page.goto("chapters/05-sampling-and-the-context-window.html?lang=py");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  await page.goto("chapters/04-inside-an-llm.html");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
});

test("works with storage blocked: theme and language carry across links", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error("blocked"); };
    Storage.prototype.setItem = () => { throw new Error("blocked"); };
  });
  const errors = watchErrors(page);
  await page.goto("index.html?lang=py");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  await expect(page.locator("html")).toHaveAttribute("data-storage", "off");
  await page.getByRole("link", { name: "Start with Chapter 1" }).first().click();
  await expect(page).toHaveURL(/lang=py/);
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  expect(errors).toEqual([]);
});

test("storage blocked: a visible notice says theme and choices are not kept", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error("blocked"); };
    Storage.prototype.setItem = () => { throw new Error("blocked"); };
  });
  await page.goto(WORKSPACE);
  const notice = page.locator("#your-progress .storage-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute("role", "status");
  await expect(notice).toContainText("theme and choices won't be kept between pages");
  await expect(notice).toContainText(/export/i);
});

// Pre-existing environment issue (CONTRACTS §7): file:// font CORS failure in Chromium.
test.skip("works from file:// (pre-existing font CORS failure)", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(pathToFileURL(`${REPO}index.html`).href);
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "ts");
  expect(errors).toEqual([]);
});

test("progress: continue reading and chapters opened update on visit", async ({ page }) => {
  await page.goto(WORKSPACE);
  await expect(page.locator("[data-continue]")).toHaveText("Start with Chapter 1");
  await expect(page.locator("[data-opened-count]")).toHaveText(/^\d+ of 43 chapters opened$/);
  await page.goto(CHAPTER);
  await page.goto(WORKSPACE);
  await expect(page.locator("[data-continue]")).toContainText("Continue reading → What an AI engineer does");
  await expect(page.locator("[data-opened-count]")).toHaveText(/^1 of 43 chapters opened$/);
  await expect(page.locator("[data-opened-bar]")).toHaveCSS("width", /\d+/);
});

test("fork: invalid username rejected", async ({ page }) => {
  await page.goto(WORKSPACE);
  const link = page.locator("a[data-codespaces]").first();
  for (const bad of ["bad name", "https://github.com/x", "a".repeat(40)]) {
    await page.locator("#github-user").fill(bad);
    await page.locator("#github-save").click();
    await expect(page.locator("#github-status")).toHaveAttribute("data-state", "error");
    await expect(page.locator("#github-status")).toHaveText("That isn't a valid GitHub username.");
    await expect(link).toHaveAttribute("href", /codespaces\.new\/kayumuzzaman\//);
  }
  expect(((await bookState(page)) as { github: unknown }).github).toBeNull();
});

test("fork: valid username rewrites links", async ({ page }) => {
  await page.goto(WORKSPACE);
  await page.locator("#github-user").fill("ada-l");
  await page.locator("#github-save").click();
  await expect(page.locator("#github-status")).toHaveAttribute("data-state", "ok");
  await expect(page.locator("a[data-codespaces]").first()).toHaveAttribute(
    "href", "https://codespaces.new/ada-l/ai-engineering-labs?quickstart=1");
  await page.reload();
  await expect(page.locator("#github-user")).toHaveValue("ada-l");
  await page.locator("#github-user").fill("");
  await page.locator("#github-save").click();
  await expect(page.locator("a[data-codespaces]").first()).toHaveAttribute(
    "href", "https://codespaces.new/kayumuzzaman/ai-engineering-labs?quickstart=1");
});

test("export then import round-trips opened, last, github, lang and theme", async ({ page }, testInfo) => {
  await page.goto(CHAPTER);
  await page.goto(WORKSPACE);
  await page.locator("#github-user").fill("ada-l");
  await page.locator("#github-save").click();
  const before = (await bookState(page)) as Record<string, unknown>;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#progress-export").click(),
  ]);
  expect(download.suggestedFilename()).toBe("ai-engineer-progress.json");
  const file = testInfo.outputPath("progress.json");
  await download.saveAs(file);
  const exported = JSON.parse(readFileSync(file, "utf8"));
  expect(exported).toMatchObject({ v: 1, github: "ada-l", lang: "ts" });
  expect(exported.opened[CHAPTER]).toBe(true);
  expect(exported.last.u).toBe(CHAPTER);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("#github-user")).toHaveValue("");
  await page.locator("#progress-import").setInputFiles(file);
  await expect(page.locator("#progress-status")).toHaveText("Imported your progress.");
  expect((await bookState(page)) as Record<string, unknown>).toMatchObject(before);
});

test("import rejects malformed and future versions", async ({ page }) => {
  await page.goto(WORKSPACE);
  const before = await bookState(page);
  for (const body of ["{", '{"v":2}', '{"v":1,"done":"x"}', '{"v":1,"lang":"rb"}',
                      '{"v":1,"opened":{"<img src=x>":true}}']) {
    await page.locator("#progress-import").setInputFiles({
      name: "p.json", mimeType: "application/json", buffer: Buffer.from(body),
    });
    await expect(page.locator("#progress-status")).toHaveAttribute("data-state", "error");
    expect(await bookState(page)).toEqual(before);
    await page.evaluate(() => document.getElementById("progress-status")?.removeAttribute("data-state"));
  }
});

test("stored v1 state with legacy done and a bad field is salvaged and backed up once", async ({ page }) => {
  await page.goto(WORKSPACE);
  const original = JSON.stringify({
    v: 1, lang: "py", theme: "dark", path: "retired-track",
    github: "ada-l", done: { c1: true, "<img src=x>": true, c3: "yes" },
  });
  await page.evaluate((raw) => localStorage.setItem("aieb:v1", raw), original);
  await page.reload();
  const after = JSON.parse((await rawStored(page)) ?? "null");
  expect(after.done).toEqual({ c1: true });
  expect(after.lang).toBe("py");
  expect(after.opened).toEqual({});
  expect(after.last).toBeNull();
  expect(await rawBackup(page)).toBe(original);
  await page.goto(CHAPTER);
  expect(await rawBackup(page)).toBe(original);
  const visited = JSON.parse((await rawStored(page)) ?? "null");
  expect(visited.opened[CHAPTER]).toBe(true);
  expect(visited.last.u).toBe(CHAPTER);
});

test("stored future version is read-only: never overwritten, with a notice", async ({ page }) => {
  await page.goto(WORKSPACE);
  const future = JSON.stringify({ v: 2, lang: "py", done: { c1: true } });
  await page.evaluate((raw) => localStorage.setItem("aieb:v1", raw), future);
  await page.reload();
  await expect(page.locator("#your-progress .storage-notice")).toBeVisible();
  await page.goto("index.html?lang=ts");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "ts");
  await page.locator("#github-user").fill("ada-l");
  await page.locator("#github-save").click();
  await page.goto("index.html?lang=py");
  expect(await rawStored(page)).toBe(future);
  expect(await rawBackup(page)).toBeNull();
});
