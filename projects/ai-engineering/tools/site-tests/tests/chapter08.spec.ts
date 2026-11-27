import { expect, test } from "./fixtures";

const CHAPTER = "chapters/08-reasoning-models-and-thinking.html";

for (const width of [375, 1280]) {
  test.skip(`effort playground renders from disk at ${width} px with no NaN`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const requests: string[] = [];
    page.on("request", (request) => {
      if (!request.url().startsWith("file:") && !/fonts\.(googleapis|gstatic)\.com/.test(request.url())) {
        requests.push(request.url());
      }
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(new URL(`../../../${CHAPTER}`, import.meta.url).href);
    const playground = page.locator("#effort-playground");
    const rows = playground.locator("tbody tr");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0).locator("th")).toHaveText("Thinking off");
    await expect(rows.nth(2).locator("td").nth(0)).toHaveText("88.0%");
    await expect(rows.nth(2).locator("td").nth(1)).toHaveText("$43.03");
    await expect(rows.nth(2).locator("td").nth(2)).toHaveText("3.70 s");
    await expect(rows.nth(2)).toHaveAttribute("aria-current", "true");
    const status = playground.locator("[data-effort-status]");
    await expect(status).toHaveText(
      "Medium effort, Example model L: 88.0% accuracy, $43.03 per 1,000 requests, 3.70 s mean delay. " +
        "Compared with thinking off: +17.0 points, 6.3× the cost, 3.6× the delay. " +
        "At 10,000 requests a day: $430.27 a day.",
    );
    expect(await playground.textContent()).not.toMatch(/NaN|undefined|Infinity/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
  });
}

test("effort playground follows the model, the effort and the volume", async ({ page }) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#effort-playground");
  const status = playground.locator("[data-effort-status]");
  await page.locator("#effort-level").selectOption("high");
  await expect(status).toContainText("High effort, Example model L: 91.0% accuracy, $98.00 per 1,000 requests, 7.15 s");
  await expect(status).toContainText("+20.0 points, 14.3× the cost, 6.9× the delay");
  await expect(playground.locator("tbody tr").nth(3)).toHaveAttribute("aria-current", "true");
  await page.locator("#effort-model").selectOption("example-small");
  await expect(status).toContainText("High effort, Example model S: 80.0% accuracy, $17.58 per 1,000 requests, 3.38 s");
  await page.locator("#effort-level").selectOption("none");
  await expect(status).toContainText("Thinking off, Example model S: 56.2% accuracy");
  await expect(status).toContainText("This is the baseline.");
  await page.locator("#effort-volume").fill("2500");
  await expect(status).toContainText("At 2,500 requests a day: $2.85 a day.");
  await page.locator("#effort-volume").fill("-3");
  await expect(status).toContainText("Requests a day must be a whole number from 0 to 10,000,000.");
  expect(await playground.textContent()).not.toMatch(/NaN|undefined|Infinity/);
  await page.getByRole("button", { name: "Reset effort playground" }).click();
  await expect(page.locator("#effort-level")).toHaveValue("medium");
  await expect(page.locator("#effort-model")).toHaveValue("example-large");
  await expect(page.locator("#effort-volume")).toHaveValue("10000");
  await expect(status).toContainText("Medium effort, Example model L");
});

test("the volume field is marked invalid and points at its error message", async ({ page }) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#effort-playground");
  const volume = playground.locator("#effort-volume");
  const status = playground.locator("[data-effort-status]");
  const statusId = await status.getAttribute("id");
  expect(statusId).toBeTruthy();

  // Valid to begin with: no error state, no description.
  await expect(volume).not.toHaveAttribute("aria-invalid", "true");
  await expect(volume).not.toHaveAttribute("aria-describedby", /.*/);

  await page.locator("#effort-volume").fill("99999999");
  await expect(status).toContainText("Requests a day must be a whole number from 0 to 10,000,000.");
  await expect(volume).toHaveAttribute("aria-invalid", "true");
  await expect(volume).toHaveAttribute("aria-describedby", statusId as string);

  await page.locator("#effort-volume").fill("");
  await expect(volume).toHaveAttribute("aria-invalid", "true");
  await expect(volume).toHaveAttribute("aria-describedby", statusId as string);

  // A valid value clears both again.
  await page.locator("#effort-volume").fill("2500");
  await expect(status).toContainText("At 2,500 requests a day:");
  await expect(volume).not.toHaveAttribute("aria-invalid", "true");
  await expect(volume).not.toHaveAttribute("aria-describedby", /.*/);
});

test("exercise hints open one at a time", async ({ page }) => {
  await page.goto(CHAPTER);
  const hints = page.locator('details[name="hints-08-2"]');
  await hints.nth(0).locator("summary").click();
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  await expect(hints.nth(1)).toHaveAttribute("open", "");
});

test("code shows both languages, labelled, without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(new URL(`../../../${CHAPTER}`, import.meta.url).href);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#effort-playground [data-effort-status]")).toContainText("Enable JavaScript");
  } finally {
    await context.close();
  }
});
