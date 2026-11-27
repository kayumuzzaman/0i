import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The site is served from the parent of the repo, so pages live under /ai-engineering/,
// the same subpath GitHub Pages uses.
// SITE_PARENT overrides it for checkouts whose folder is not named ai-engineering (for example a git worktree):
// point it at a folder that contains a symlink named ai-engineering to the checkout.
// SITE_PORT overrides the port, so several checkouts can run their site tests at the same time.
const port = process.env.SITE_PORT ?? "8123";
const parentOfRepo = process.env.SITE_PARENT ?? fileURLToPath(new URL("../../..", import.meta.url));

// The a11y spec runs in Chromium only (axe is engine-independent); layout.spec.ts and behaviour.spec.ts
// run in every engine, because WebKit styles controls (select, buttons) differently.
const chromiumOnly = [/a11y\.spec\.ts$/];

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // CI runners occasionally crash a Firefox page under heavy axe scans; retry there.
  retries: process.env.CI ? 2 : 0,
  reporter: [["line"]],
  use: {
    baseURL: `http://127.0.0.1:${port}/ai-engineering/`,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: chromiumOnly },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: chromiumOnly },
  ],
  webServer: {
    command: `python3 -m http.server ${port} --bind 127.0.0.1`,
    cwd: parentOfRepo,
    url: `http://127.0.0.1:${port}/ai-engineering/index.html`,
    reuseExistingServer: !process.env.CI,
    // http.server logs every request to stderr; keep the test output clean.
    stdout: "ignore",
    stderr: "ignore",
  },
});
