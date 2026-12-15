import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // The installed Chrome spares contributors a separate browser download.
    ...(process.env.CI ? {} : { channel: "chrome" }),
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
});
