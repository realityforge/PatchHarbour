import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";

import { chromium, expect, test } from "@playwright/test";

test("renders the built panel against a content-script contract", async () => {
  const dist = resolve(import.meta.dirname, "../../dist");
  const server = createServer((request, response) => {
    const path = resolve(dist, `.${request.url ?? "/panel.html"}`);
    response.setHeader(
      "Content-Type",
      path.endsWith(".js")
        ? "text/javascript"
        : path.endsWith(".css")
          ? "text/css"
          : path.endsWith(".png")
            ? "image/png"
            : "text/html",
    );
    createReadStream(path)
      .on("error", () => {
        response.statusCode = 404;
        response.end();
      })
      .pipe(response);
  });
  await new Promise<void>((resolveListen) =>
    server.listen(0, "127.0.0.1", resolveListen),
  );
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Fixture server failed.");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      let savedPatterns = {
        version: 1,
        patterns: [
          { id: "docs", name: "Documentation", expression: "docs/**" },
        ],
      };
      const storageListeners: ((
        changes: Record<string, chrome.storage.StorageChange>,
      ) => void)[] = [];
      let snapshot = {
        type: "page-snapshot",
        routeKey: "realityforge/braid/pull/8/changes",
        revision: 1,
        completeness: "complete",
        files: [{ path: "src/example.ts", viewed: false, generated: false }],
        totalCount: 43,
        discovering: false,
        whitespaceIgnored: false,
        filter: { desired: false, observed: false, status: "ready" },
      };
      Object.assign(globalThis, {
        chrome: {
          tabs: {
            query: () => Promise.resolve([{ id: 1 }]),
            connect: () => ({
              disconnect: () => undefined,
              onDisconnect: { addListener: () => undefined },
            }),
            onActivated: {
              addListener: () => undefined,
              removeListener: () => undefined,
            },
            sendMessage: (
              _id: number,
              request: { type: string; desired?: boolean },
            ) => {
              if (request.type === "snapshot-request")
                return Promise.resolve(snapshot);
              if (request.type === "whitespace-request") {
                snapshot = {
                  ...snapshot,
                  whitespaceIgnored: request.desired === true,
                };
                return Promise.resolve({ type: "whitespace-result", ok: true });
              }
              return Promise.resolve({ type: "filter-result", ok: true });
            },
          },
          storage: {
            sync: {
              get: () => Promise.resolve({ savedPatterns }),
              set: (value: { savedPatterns: typeof savedPatterns }) => {
                savedPatterns = value.savedPatterns;
                for (const listener of storageListeners)
                  listener({ savedPatterns: { newValue: savedPatterns } });
                return Promise.resolve();
              },
            },
            onChanged: {
              addListener: (
                listener: (
                  changes: Record<string, chrome.storage.StorageChange>,
                ) => void,
              ) => storageListeners.push(listener),
              removeListener: (
                listener: (
                  changes: Record<string, chrome.storage.StorageChange>,
                ) => void,
              ) => {
                const index = storageListeners.indexOf(listener);
                if (index >= 0) storageListeners.splice(index, 1);
              },
            },
          },
          runtime: {
            onMessage: {
              addListener: () => undefined,
              removeListener: () => undefined,
            },
          },
        },
      });
    });
    await page.goto(`http://127.0.0.1:${String(address.port)}/panel.html`);
    await expect(
      page.getByRole("heading", { name: "PatchHarbour" }),
    ).toBeVisible();
    await expect(page.getByText("1/43 files discovered")).toBeVisible();
    await expect(
      page.getByText("Actions affect discovered files only."),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Mark viewed" }).first(),
    ).toBeEnabled();
    const ignoreWhitespace = page.getByRole("button", {
      name: "Ignore whitespace",
    });
    await ignoreWhitespace.click();
    await expect(
      page.getByRole("button", { name: "Applying…" }),
    ).toBeDisabled();
    await expect(ignoreWhitespace).toHaveClass(/active/);
    await expect(page.getByText("Whitespace ignored.")).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Mark files matching Documentation as viewed",
      }),
    ).toBeEnabled();
    const removal = page.getByRole("button", {
      name: "Remove saved pattern Documentation",
    });
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toBe("Remove saved pattern “Documentation”?");
      await dialog.dismiss();
    });
    await removal.click();
    await expect(removal).toBeVisible();

    await page
      .getByRole("button", { name: /Documentation/ })
      .first()
      .click();
    await expect(page.getByPlaceholder("Pattern name")).toHaveValue(
      "Documentation",
    );
    await expect(page.getByRole("button", { name: "Update" })).toBeVisible();
    page.once("dialog", async (dialog) => dialog.accept());
    await removal.click();
    await expect(
      page.getByRole("button", { name: "Remove saved pattern Documentation" }),
    ).toHaveCount(0);
    await expect(page.getByPlaceholder("Pattern name")).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Save current" }),
    ).toBeVisible();
  } finally {
    await browser.close();
    server.close();
  }
});
