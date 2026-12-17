import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/desktop-e2e",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: "list",
});
