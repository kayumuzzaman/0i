import { expect, test as base } from "@playwright/test";

// Google Fonts (display=swap) loads from the network and re-lays the page out when it arrives, which can
// move a button after Playwright has computed its click point (seen as rare WebKit click failures).
// The tests never need the web fonts, so every context stubs the two font hosts: the page renders with
// its fallback fonts from the first frame, and the tests also stop depending on the network.
const FONT_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

export const test = base.extend({
  context: async ({ context }, use) => {
    // Fulfil with an empty stylesheet instead of aborting, so the page logs no "failed to load" console error.
    await context.route(FONT_HOSTS, (route) => route.fulfill({ status: 200, contentType: "text/css", body: "" }));
    await use(context);
  },
});

export { expect };
