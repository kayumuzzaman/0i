import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/09-open-local-and-in-browser-models.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

const FIRST_REPLY =
  "Quantisation stores a model's weights in fewer bits, so the model takes less memory, usually at some cost in accuracy.";

test.describe.skip("replay playground from disk", () => {
  for (const width of [375, 1280]) {
    test(`replays the recording at ${width} px with no network and no console errors`, async ({ page }) => {
      const requests: string[] = [];
      const errors: string[] = [];
      page.on("request", (request) => {
        if (!/^(file|data|blob):/.test(request.url()) && !/fonts\.(googleapis|gstatic)\.com/.test(request.url())) {
          requests.push(request.url());
        }
      });
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.goto(FROM_DISK);
      const root = page.locator("#browser-replay");
      await expect(root.locator("[data-replay-model]")).toHaveText("onnx-community/Qwen2.5-0.5B-Instruct");
      await expect(root.locator("[data-replay-status]")).toContainText("Ready");
      await root.getByLabel("Speed").selectOption("0");
      await root.getByRole("button", { name: "Replay", exact: true }).click();
      await expect(root.locator("[data-replay-output]")).toHaveText(FIRST_REPLY);
      await expect(root.locator("[data-replay-status]")).toContainText("EXAMPLE numbers: 24 tokens");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("a timed replay streams piece by piece and can be reset", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(CHAPTER);
  const root = page.locator("#browser-replay");
  const output = root.locator("[data-replay-output]");
  await root.getByLabel("Speed").selectOption("1");
  await root.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(root.locator("[data-replay-status]")).toContainText("Replaying the EXAMPLE reply");
  await expect(root.getByRole("button", { name: "Replay", exact: true })).toBeDisabled();
  await expect(output).not.toHaveText("");
  await expect(output).not.toHaveText(FIRST_REPLY);
  await root.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(output).toHaveText("");
  await expect(root.getByRole("button", { name: "Replay", exact: true })).toBeEnabled();
  await root.getByLabel("Speed").selectOption("8");
  await root.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(output).toHaveText(FIRST_REPLY);
  await expect(root.locator("[data-replay-status]")).toContainText("Done.");
});

test("a reduced-motion reader gets the whole reply at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(CHAPTER);
  const root = page.locator("#browser-replay");
  await root.getByLabel("Speed").selectOption("1");
  await root.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(root.locator("[data-replay-output]")).toHaveText(FIRST_REPLY);
});

test("the prompt follows the chosen turn and template, and grows with the history", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#browser-replay");
  const prompt = root.locator("[data-replay-prompt]");
  await expect(prompt).toContainText("<|im_start|>user");
  await expect(prompt).toContainText("what does quantisation do");
  const first = (await prompt.textContent()) ?? "";
  await root.getByLabel("Turn").selectOption("2");
  await expect(prompt).toContainText("three-line poem");
  const third = (await prompt.textContent()) ?? "";
  expect(third.length).toBeGreaterThan(first.length);
  expect(third).toContain(FIRST_REPLY);
  await root.getByLabel("Chat template").selectOption("mistral");
  await expect(prompt).toContainText("[INST]");
  await expect(prompt).not.toContainText("<|im_start|>");
  await root.getByLabel("Chat template").selectOption("zephyr");
  await expect(prompt).toContainText("<|user|>");
  await expect(prompt).toHaveText(/<\|assistant\|>\s*$/);
});

test("Show the full reply skips the timing, and the output regions are keyboard focusable", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#browser-replay");
  await root.getByLabel("Turn").selectOption("1");
  await root.getByRole("button", { name: "Show the full reply" }).click();
  await expect(root.locator("[data-replay-output]")).toContainText("chat template");
  for (const selector of ["[data-replay-prompt]", "[data-replay-output]"]) {
    await root.locator(selector).focus();
    await expect(root.locator(selector)).toBeFocused();
  }
});

test("real snippets follow the language tabs", async ({ page }) => {
  await page.goto(CHAPTER);
  await expect(page.locator('pre.code[data-lang-only="ts"]')).toHaveCount(5);
  await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
  await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeHidden();
  await selectPythonTab(page);
  await expectLanguage(page, "py");
  await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
  await expect(page.locator('pre.output[data-lang-only="py"]').first()).toContainText("im_start");
});

test("Listen can start and stop through the browser speech interface", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: { speak() {}, cancel() {} } });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
  });
  await page.goto(CHAPTER);
  const listen = page.locator("button.zi-listen");
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "true");
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "false");
});

test("exercise hints are exclusive and the page stays within 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const hints = page.locator('details[name="hints-09-2"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  await expect(hints.nth(1)).toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("every scrollable region can be reached with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const bad = await page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("main *")) {
      const style = getComputedStyle(element);
      const scrolls =
        (style.overflowX === "auto" || style.overflowX === "scroll" || style.overflowY === "auto" || style.overflowY === "scroll") &&
        (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight);
      if (scrolls && element.tabIndex < 0) found.push(element.outerHTML.slice(0, 80));
    }
    return found;
  });
  expect(bad).toEqual([]);
});

test("chapter text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("pre.code")).toHaveCount(10);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#browser-replay [data-replay-status]")).toContainText("Enable JavaScript");
    await expect(page.locator("#why")).toContainText("core path");
  } finally {
    await context.close();
  }
});
