import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { chromium, expect, test, type BrowserContext } from "@playwright/test";

const fixture = readFileSync(
  resolve(import.meta.dirname, "../fixtures/github-pr-changes.html"),
  "utf8",
);
const githubUrl =
  "https://github.com/acme/widget/pull/7/changes?show-viewed-files=true";

test("runs the packaged extension against a GitHub pull request", async () => {
  const dist = resolve(import.meta.dirname, "../../dist");
  const userDataDir = await mkdtemp(join(tmpdir(), "patchharbour-chrome-"));
  let context: BrowserContext | undefined;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath:
        process.env.CHROME_EXECUTABLE_PATH ?? chromium.executablePath(),
      headless: false,
      args: [
        "--disable-gpu",
        "--no-sandbox",
        `--disable-extensions-except=${dist}`,
        `--load-extension=${dist}`,
      ],
    });
    await context.route("https://github.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: fixture }),
    );

    const serviceWorker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    expect(serviceWorker.url()).toMatch(
      /^chrome-extension:\/\/[a-p]{32}\/background\.js$/,
    );
    const extensionId = new URL(serviceWorker.url()).host;

    const github = context.pages()[0] ?? (await context.newPage());
    await github.goto(githubUrl);
    await expect(github.locator("#patchharbour-open")).toBeAttached();

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/panel.html`);
    await github.bringToFront();

    await expect(
      panel.getByRole("heading", { name: "PatchHarbour" }),
    ).toBeVisible();
    await expect(panel.getByText("4/4 files discovered")).toBeVisible();

    const expression = panel.getByLabel("Glob or /regex/");
    await expression.fill("src/app.ts");
    const matchSection = panel
      .getByRole("heading", { name: "Match files" })
      .locator("..")
      .locator("..");

    await matchSection.getByRole("button", { name: "Mark viewed" }).click();
    await expect(panel.getByText("Changed 1 files.")).toBeVisible();
    await expect(github.locator("#diff-source button")).toHaveAttribute(
      "aria-label",
      "Viewed",
    );

    await matchSection.getByRole("button", { name: "Mark unviewed" }).click();
    await expect(panel.getByText("Changed 1 files.")).toBeVisible();
    await expect(github.locator("#diff-source button")).toHaveAttribute(
      "aria-label",
      "Not Viewed",
    );
    await expect(github.locator("#diff-docs button")).toHaveAttribute(
      "aria-label",
      "Viewed",
    );

    await panel.getByRole("button", { name: "Hide viewed" }).click();
    await github.waitForURL(/show-viewed-files=false/);
    await expect(panel.getByText("Hide viewed files on.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(github.locator("#patchharbour-open")).toBeAttached();

    await expression.fill("docs/guide.md");
    await matchSection.getByRole("button", { name: "Mark unviewed" }).click();
    await expect(panel.getByText("Changed 1 files.")).toBeVisible({
      timeout: 15_000,
    });
    await github.waitForURL(/show-viewed-files=false/);

    await panel.getByRole("button", { name: "Ignore whitespace" }).click();
    await github.waitForURL(/w=1/);
    expect(github.url()).toContain("show-viewed-files=false");
    await expect(panel.getByText("Whitespace ignored.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(panel.getByText("4/4 files discovered")).toBeVisible();
  } finally {
    await context?.close();
    await rm(userDataDir, { force: true, recursive: true });
  }
});
