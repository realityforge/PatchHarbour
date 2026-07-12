import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { chromium, expect, test, type BrowserContext } from "@playwright/test";

test("loads the packaged extension", async () => {
  const executablePath = process.env.CHROME_EXECUTABLE_PATH;
  if (!executablePath) throw new Error("CHROME_EXECUTABLE_PATH is required.");

  const dist = resolve(import.meta.dirname, "../../dist");
  const userDataDir = await mkdtemp(join(tmpdir(), "patchharbour-chrome-"));
  let context: BrowserContext | undefined;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath,
      headless: false,
      args: [
        "--disable-gpu",
        "--no-sandbox",
        `--disable-extensions-except=${dist}`,
        `--load-extension=${dist}`,
      ],
    });
    const serviceWorker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    expect(serviceWorker.url()).toMatch(
      /^chrome-extension:\/\/[a-p]{32}\/background\.js$/,
    );

    const extensionId = new URL(serviceWorker.url()).host;
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/panel.html`);
    await expect(
      page.getByRole("heading", { name: "PatchHarbour" }),
    ).toBeVisible();
  } finally {
    await context?.close();
    await rm(userDataDir, { force: true, recursive: true });
  }
});
