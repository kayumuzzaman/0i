import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Project A's web page in its offline demo mode: no backend, Chapter 7's EXAMPLE
// recordings replayed in the page as the same server-sent events the backends send.
const PAGE = "code/shared/a-chatbot-web/index.html";
const OVER_HTTP = `${PAGE}?demo`;
const FROM_DISK = new URL(`../../../${PAGE}`, import.meta.url).href;
const REPLY =
  "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model.";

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

async function send(page: Page, text: string) {
  await page.getByLabel("Message").fill(text);
  await page.getByLabel("Message").press("Enter");
  await expect(page.getByRole("status")).toContainText("Reply complete", { timeout: 15_000 });
  return page.locator("#log li.assistant").last();
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const [where, url] of [
  ["over http", OVER_HTTP],
  ["from disk", FROM_DISK],
] as const) {
  for (const width of [375, 1280]) {
    test(`${where} at ${width} px: streams, switches provider, thinks harder and goes local`, async ({ page }) => {
      const seen = watch(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      await expect(page.locator("#mode")).toContainText("Offline demo");
      await expect(page.getByLabel("Provider").locator("option")).toHaveCount(5);
      await noSideScroll(page);

      // Streams: the reply grows piece by piece, then the meta line appears.
      await page.getByLabel("Message").fill("Why pin a model?");
      await page.getByRole("button", { name: "Send" }).click();
      const reply = page.locator("#log li.assistant").last();
      await expect(page.locator("#log-region")).toHaveAttribute("aria-busy", "true");
      await expect(reply.locator(".text")).not.toHaveText(REPLY);
      await expect(page.getByRole("status")).toContainText("Reply complete", { timeout: 15_000 });
      await expect(reply.locator(".text")).toHaveText(REPLY);
      await expect(reply.locator(".meta")).toContainText("anthropic · claude-opus-5-5");
      await expect(page.locator("#log-region")).toHaveAttribute("aria-busy", "false");

      // Provider switch: the model menu follows and the reply names the new model.
      await page.getByLabel("Provider").selectOption("openai");
      await expect(page.getByLabel("Model")).toHaveValue("gpt-6.2-astra");
      await page.getByLabel("Model").selectOption("gpt-6-luna");
      const openai = await send(page, "Again, from OpenAI");
      await expect(openai.locator(".meta")).toContainText("openai · gpt-6-luna");

      // Think harder: sent as high effort to a model that accepts it.
      await page.getByLabel("Think harder").check();
      await expect(page.locator("#effort-note")).toContainText("sends reasoning effort high");
      const harder = await send(page, "Think about it");
      await expect(harder.locator(".meta")).toContainText("effort: high");

      // Local only: only Ollama is offered, and its model takes no effort setting.
      await page.getByLabel("Local only").check();
      await expect(page.locator("#mode")).toContainText("Local only");
      await expect(page.getByLabel("Provider").locator("option")).toHaveCount(1);
      await expect(page.getByLabel("Provider")).toHaveValue("ollama");
      await expect(page.locator("#effort-note")).toContainText("takes no effort setting");
      const local = await send(page, "And locally?");
      await expect(local.locator(".meta")).toContainText("ollama · llama3.2:1b");
      await expect(local.locator(".meta")).toContainText("effort not sent");
      await expect(local.locator(".text")).toHaveText(REPLY);

      await expect(page.locator("#log li")).toHaveCount(8);
      await noSideScroll(page);
      if (width === 375) {
        const small = await page.evaluate(() =>
          [...document.querySelectorAll("button, select, textarea, label.toggle")]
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

test("history survives a reload, and New chat clears it", async ({ page }) => {
  const seen = watch(page);
  await page.goto(OVER_HTTP);
  await send(page, "Remember me");
  await page.reload();
  await expect(page.locator("#log li")).toHaveCount(2);
  await expect(page.locator("#log li.user .text")).toHaveText("Remember me");
  await expect(page.locator("#log li.assistant .text")).toHaveText(REPLY);
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.locator("#log li")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Provider").locator("option")).toHaveCount(5);
  await expect(page.locator("#log li")).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("a saved history longer than the server's 200-turn cap is trimmed, not stuck", async ({ page }) => {
  const seen = watch(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const messages = Array.from({ length: 250 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `turn ${i}`,
    }));
    localStorage.setItem("project-a-chatbot", JSON.stringify({ messages }));
  });
  await page.goto(OVER_HTTP);
  await expect(page.locator("#log li")).toHaveCount(200);
  await expect(page.locator("#log li .text").first()).toHaveText("turn 50");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await expect(page.locator("#log-region")).toHaveAttribute("aria-busy", "false");
  // The cap holds as the chat goes on: the oldest pair makes room for the new one.
  const reply = await send(page, "one more");
  await expect(reply.locator(".text")).toHaveText(REPLY);
  await expect(page.locator("#log li")).toHaveCount(202);
  await page.reload();
  await expect(page.locator("#log li")).toHaveCount(200);
  await expect(page.locator("#log li .text").first()).toHaveText("turn 52");
  expect(seen.errors).toEqual([]);
});

test("a reply or message that looks like HTML is shown as text and never runs", async ({ page }) => {
  const seen = watch(page);
  const evil = '<img src=x onerror="window.__xss=1"><a href="javascript:window.__xss=2">click</a>';
  await page.addInitScript((payload) => {
    const delta = (text: string) => ({
      event: "content_block_delta",
      data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    });
    const half = Math.floor(payload.length / 2);
    const stream = { label: "test", events: [delta(payload.slice(0, half)), delta(payload.slice(half))] };
    (window as unknown as { CH7_STREAMS: unknown }).CH7_STREAMS = {
      provenance: "test",
      prompt: "test",
      streams: { anthropic: stream, openai: stream, gemini: stream, compatible: stream },
    };
  }, evil);
  await page.goto(OVER_HTTP);
  const reply = await send(page, evil);
  await expect(reply.locator(".text")).toHaveText(evil);
  await expect(page.locator("#log li.user .text")).toHaveText(evil);
  await expect(page.locator("#log img, #log a, #log script")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#log li.assistant .text")).toHaveText(evil);
  await expect(page.locator("#log img, #log a")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(seen.errors).toEqual([]);
});

test("Stop ends a reply early and keeps it out of the history", async ({ page }) => {
  await page.goto(OVER_HTTP);
  await page.getByLabel("Message").fill("Stop me");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("Stopped");
  await page.reload();
  await expect(page.getByLabel("Provider").locator("option")).toHaveCount(5);
  await expect(page.locator("#log li")).toHaveCount(0);
});

test("the keyboard reaches every control, and Shift+Enter adds a line", async ({ page, browserName }) => {
  await page.goto(OVER_HTTP);
  await expect(page.getByLabel("Provider").locator("option")).toHaveCount(5);
  const skip = page.getByRole("link", { name: "Skip to the message box" });
  // WebKit's default Tab skips links (Safari's "press Tab to highlight" setting is off).
  if (browserName === "webkit") await skip.focus();
  else await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Message")).toBeFocused();
  await page.keyboard.type("line one");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("line two");
  await expect(page.getByLabel("Message")).toHaveValue("line one\nline two");
  // WebKit's default Tab also skips checkboxes and buttons, so the order is checked in Chromium.
  if (browserName === "webkit") return;
  const order: string[] = [];
  await page.locator("#provider").focus();
  for (let i = 0; i < 5; i++) {
    order.push(await page.evaluate(() => document.activeElement?.id ?? ""));
    await page.keyboard.press("Tab");
  }
  expect(order).toEqual(["provider", "model", "think", "local-only", "new-chat"]);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`no axe violations in the ${colorScheme} theme, before and after a reply`, async ({ page, browserName }) => {
    test.skip(browserName === "firefox" && !!process.env.CI, "Firefox crashes the page during this axe scan on CI runners; Chromium and WebKit run it there");
    await page.emulateMedia({ colorScheme });
    await page.goto(OVER_HTTP);
    await expect(page.getByLabel("Provider").locator("option")).toHaveCount(5);
    const before = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(before.violations.map((v) => v.id)).toEqual([]);
    await send(page, "Hello");
    const after = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(after.violations.map((v) => v.id)).toEqual([]);
  });
}
