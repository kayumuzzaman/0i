import { expect, type Page } from "@playwright/test";

/** UI2 language tests: the top-bar switch is gone; select the first tabbed code block's tab. */
function firstTabbedGroup(page: Page) {
  return page.locator(".zi-code:has(.zi-code-tabs)").first();
}

export async function selectPythonTab(page: Page): Promise<void> {
  await firstTabbedGroup(page).getByRole("tab", { name: "Python", exact: true }).click();
}

export async function selectTypeScriptTab(page: Page): Promise<void> {
  await firstTabbedGroup(page).getByRole("tab", { name: "TypeScript", exact: true }).click();
}

/** One language per page: every tablist and every panel follows the selection. */
export async function expectLanguage(page: Page, lang: "ts" | "py"): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", lang);
  const other = lang === "ts" ? "py" : "ts";
  await expect(page.locator(`[role="tab"][data-lang="${lang}"]`).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(`[role="tab"][data-lang="${other}"]`).first()).toHaveAttribute("aria-selected", "false");
  const panels = page.locator('pre[role="tabpanel"][data-lang-only]');
  const count = await panels.count();
  for (let i = 0; i < count; i++) {
    const panel = panels.nth(i);
    if ((await panel.getAttribute("data-lang-only")) === lang) await expect(panel).toBeVisible();
    else await expect(panel).toBeHidden();
  }
}
