import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Project B's web page in its offline demo mode: no backend, the recorded provider's table
// replayed in the page, the same table the TypeScript and Python backends replay.
const PAGE = "code/shared/b-triage-web/index.html";
const OVER_HTTP = `${PAGE}?demo`;
const FROM_DISK = new URL(`../../../${PAGE}`, import.meta.url).href;

// The fifteen tickets of the held-out split, and what the recording answers for each.
const BUG_SUBJECT = "Edited runbook absent from search (initial report)";
const INJECTION_SUBJECT = "Vendor note contains an instruction marker (initial report)";

function watch(page: Page) {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["file:", "data:", "blob:"].includes(url.protocol) && url.hostname !== "127.0.0.1") {
      requests.push(request.url());
    }
  });
  return { errors, requests };
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const [where, url] of [
  ["over http", OVER_HTTP],
  ["from disk", FROM_DISK],
] as const) {
  for (const width of [375, 1280]) {
    test(`${where} at ${width} px: classifies a ticket, switches the prompt version and shows the scores`, async ({ page }) => {
      const seen = watch(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);

      await expect(page.locator("#mode")).toContainText("Offline demo");
      await expect(page.getByLabel("Ticket").locator("option")).toHaveCount(15);
      await expect(page.getByLabel("Prompt version").locator("option")).toHaveCount(2);
      await noSideScroll(page);

      // Classify: four separate fields, not one blob of text.
      await page.getByLabel("Ticket").selectOption({ label: BUG_SUBJECT });
      await page.getByRole("button", { name: "Classify" }).click();
      await expect(page.locator("#answer-category")).toHaveText("bug");
      await expect(page.locator("#answer-priority")).toHaveText("P2");
      await expect(page.locator("#answer-route")).toHaveText("engineering");
      await expect(page.locator("#answer-confidence")).toHaveText("0.92");
      await expect(page.locator("#answer-check")).toContainText("Right");

      // The prompt that was sent carries the ticket and nothing else about it:
      // no gold label, no id, no family, no split.
      const prompt = await page.locator("#prompt").textContent();
      expect(prompt).toContain("Subject: " + BUG_SUBJECT);
      expect(prompt).toContain("ROLE");
      expect(prompt).toContain("OUTPUT FORMAT");
      expect(prompt).not.toContain("KES-TICKET-");
      expect(prompt).not.toContain("KES-FAMILY-");
      expect(prompt).not.toContain("labels");
      expect(prompt).not.toContain("gold");
      expect(prompt).not.toContain("split");

      // Switching the prompt version changes the prompt: the version is part of the request.
      const v1Prompt = prompt;
      await page.getByLabel("Prompt version").selectOption("2");
      await page.getByRole("button", { name: "Classify" }).click();
      await expect(page.locator("#answer-category")).toHaveText("bug");
      const v2Prompt = await page.locator("#prompt").textContent();
      expect(v2Prompt).not.toBe(v1Prompt);
      expect(v2Prompt).toContain(
        "A ticket about access, roles or audit history is always security",
      );
      await expect(page.locator("#request-status")).toContainText("prompt version 2");

      // The scores: the service scores itself against the labelled split.
      await page.getByRole("button", { name: "Score the split" }).click();
      await expect(page.locator("#request-status")).toContainText("Scored 15 held-out tickets");

      const rows = page.locator("#per-category tbody tr");
      await expect(rows).toHaveCount(5);
      const byCategory = await rows.evaluateAll((trs) =>
        Object.fromEntries(
          trs.map((tr) => {
            const cells = [...tr.querySelectorAll("th, td")].map((c) => c.textContent ?? "");
            return [cells[0] ?? "", cells.slice(1)];
          }),
        ),
      );
      // The hand-computed counts: three true positives for four categories, two for security,
      // with one false positive for billing (the prompt-injection fixture).
      expect(byCategory.bug).toEqual(["3", "1", "1", "1"]);
      expect(byCategory.feature_request).toEqual(["3", "1", "1", "1"]);
      expect(byCategory.how_to).toEqual(["3", "1", "1", "1"]);
      expect(byCategory.billing).toEqual(["3", "0.75", "1", "0.8571428571428571"]);
      expect(byCategory.security).toEqual(["3", "1", "0.6666666666666666", "0.8"]);

      // The accuracy is fourteen of fifteen.
      expect(Number(await page.locator("#accuracy").textContent())).toBeCloseTo(14 / 15, 12);
      expect(Number(await page.locator("#macro-f1").textContent())).toBeCloseTo(
        (1 + 1 + 1 + 6 / 7 + 4 / 5) / 5,
        12,
      );
      expect(Number(await page.locator("#priority-accuracy").textContent())).toBeCloseTo(14 / 15, 12);
      expect(Number(await page.locator("#route-accuracy").textContent())).toBeCloseTo(14 / 15, 12);

      // The confusion matrix: one wrong cell, security into billing.
      const matrix = page.locator("#matrix tbody tr");
      await expect(matrix).toHaveCount(5);
      const counts = await matrix.evaluateAll((trs) =>
        trs.map((tr) => [...tr.querySelectorAll("td")].map((c) => Number(c.textContent))),
      );
      // The class order is the matrix's own: sorted, as the shared module sorts them.
      const classes = await page
        .locator("#matrix thead th")
        .evaluateAll((ths) => ths.slice(1).map((th) => th.textContent ?? ""));
      expect(classes).toEqual(["billing", "bug", "feature_request", "how_to", "security"]);
      const securityRow = classes.indexOf("security");
      const billingColumn = classes.indexOf("billing");
      for (let row = 0; row < counts.length; row += 1) {
        for (let column = 0; column < counts[row]!.length; column += 1) {
          if (row === column) continue;
          if (row === securityRow && column === billingColumn) continue;
          expect(counts[row]![column]).toBe(0);
        }
      }
      expect(counts[securityRow]![billingColumn]).toBe(1);

      // The one wrong ticket is the prompt-injection fixture.
      await page.locator("details.raw summary", { hasText: "wrong" }).click();
      await expect(page.locator("#wrong li")).toHaveCount(1);
      await expect(page.locator("#wrong li")).toContainText(INJECTION_SUBJECT);

      await noSideScroll(page);
      if (width === 375) {
        const small = await page.evaluate(() =>
          [...document.querySelectorAll("button, select, textarea, input")]
            .filter((el) => (el as HTMLElement).offsetParent !== null)
            .map((el) => el.getBoundingClientRect())
            .filter((box) => box.height < 43.5)
            .map((box) => `${Math.round(box.width)}x${Math.round(box.height)}`),
        );
        expect(small).toEqual([]);
      }
      expect(seen.requests).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  }
}

test("a bad answer is refused rather than shown as a classification", async ({ page }) => {
  const seen = watch(page);
  await page.goto(OVER_HTTP);
  // A subject the recorded provider was never given: it has no recording and says so.
  await page.getByLabel("Subject").fill("A ticket nobody recorded");
  await page.getByLabel("Body").fill("Nothing was recorded for this one.");
  await page.getByRole("button", { name: "Classify" }).click();
  await expect(page.locator("#answer-category")).toHaveText("—");
  await expect(page.locator("#request-status")).toContainText("no recording");
  expect(seen.errors).toEqual([]);
});

test("the prompt version is part of the request, and both versions are selectable", async ({ page }) => {
  await page.goto(OVER_HTTP);
  await expect(page.getByLabel("Prompt version").locator("option")).toHaveCount(2);
  await page.getByLabel("Prompt version").selectOption("1");
  await expect(page.getByLabel("Prompt version")).toHaveValue("1");
  await page.getByRole("button", { name: "Classify" }).click();
  const v1 = await page.locator("#prompt").textContent();
  await page.getByLabel("Prompt version").selectOption("2");
  await page.getByRole("button", { name: "Classify" }).click();
  const v2 = await page.locator("#prompt").textContent();
  expect(v1).not.toBe(v2);
});

// The panel is titled "The prompt that was sent", so it must show the prompt that was sent:
// the one built from the subject and the body the reader left in the form. Rebuilding it from
// the recorded ticket would silently throw the reader's edits away, which is the one thing the
// panel exists to show.
test("the prompt panel shows the reader's edits, not the recorded ticket", async ({ page }) => {
  await page.goto(OVER_HTTP);
  await page.getByLabel("Ticket").selectOption({ label: BUG_SUBJECT });
  await page.getByRole("button", { name: "Classify" }).click();
  const recorded = await page.locator("#prompt").textContent();
  expect(recorded).toContain("Subject: " + BUG_SUBJECT);

  // Edit the body -- the provider answers on the subject, so the classification still comes
  // back, and the prompt must carry the new body.
  const edited = "EDITED BODY: the index generation is two behind, not one.";
  await page.getByLabel("Body").fill(edited);
  await page.getByRole("button", { name: "Classify" }).click();
  await expect(page.locator("#answer-category")).toHaveText("bug");
  const after = await page.locator("#prompt").textContent();
  expect(after, "the prompt panel ignored the reader's edit").toContain(edited);
  expect(after, "the prompt panel reverted to the recorded body").not.toBe(recorded);

  // And editing the subject is carried too, when the provider can answer for it.
  await page.getByLabel("Subject").fill(BUG_SUBJECT);
  await page.getByLabel("Body").fill(edited);
  await page.getByRole("button", { name: "Classify" }).click();
  await expect(page.locator("#prompt")).toContainText(edited);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`no axe violations in the ${colorScheme} theme, before and after a classification`, async ({ page, browserName }) => {
    test.skip(browserName === "firefox" && !!process.env.CI, "Firefox crashes the page during this axe scan on CI runners; Chromium and WebKit run it there");
    await page.emulateMedia({ colorScheme });
    await page.goto(OVER_HTTP);
    await expect(page.getByLabel("Ticket").locator("option")).toHaveCount(15);
    const before = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(before.violations.map((v) => v.id)).toEqual([]);
    await page.getByRole("button", { name: "Score the split" }).click();
    await expect(page.locator("#request-status")).toContainText("Scored 15 held-out tickets");
    const after = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(after.violations.map((v) => v.id)).toEqual([]);
  });
}

// The primary button is the element a reader most needs to see clearly, so it clears the
// enhanced contrast ratio (WCAG 1.4.6, AAA: 7:1) in both themes, not only the AA one.
for (const colorScheme of ["light", "dark"] as const) {
  test(`the primary button clears the AAA contrast ratio in the ${colorScheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(OVER_HTTP);
    const enhanced = await new AxeBuilder({ page })
      .withRules(["color-contrast-enhanced"])
      .include("#classify")
      .analyze();
    expect(
      enhanced.violations.map((v) => v.id),
      `the Classify button does not clear 7:1 in the ${colorScheme} theme`,
    ).toEqual([]);
  });
}

test("the keyboard reaches every control", async ({ page, browserName }) => {
  await page.goto(OVER_HTTP);
  const skip = page.getByRole("link", { name: "Skip to the ticket" });
  // WebKit's default Tab skips links (Safari's "press Tab to highlight" setting is off).
  if (browserName === "webkit") await skip.focus();
  else await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Ticket")).toBeFocused();
  // WebKit's default Tab also skips selects and buttons, so the order is checked in Chromium.
  if (browserName === "webkit") return;
  const order: string[] = [];
  await page.locator("#ticket").focus();
  for (let i = 0; i < 3; i += 1) {
    order.push(await page.evaluate(() => document.activeElement?.id ?? ""));
    await page.keyboard.press("Tab");
  }
  expect(order).toEqual(["ticket", "version", "subject"]);
});
