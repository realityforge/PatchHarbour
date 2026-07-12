import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/extension-smoke",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  timeout: 30_000,
  workers: 1,
});
