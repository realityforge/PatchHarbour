import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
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
      const panelConnections: { tabId: number; disconnected: boolean }[] = [];
      const panelDisconnectListeners: (() => void)[][] = [];
      let runtimeLastErrorReads = 0;
      let activatedListener: ((info: { tabId: number }) => void) | undefined;
      let activeTabId = 1;
      let snapshot = {
        type: "page-snapshot",
        routeKey: "realityforge/braid/pull/8/changes",
        revision: 1,
        completeness: "complete",
        files: [
          { path: "src/example.ts", viewed: false, generated: false },
          { path: "dist/example.js", viewed: false, generated: true },
        ],
        totalCount: 2,
        discovering: false,
        whitespaceIgnored: false,
        filter: { desired: false, observed: false, status: "ready" },
      };
      const runtime = {
        onMessage: {
          addListener: () => undefined,
          removeListener: () => undefined,
        },
      };
      Object.defineProperty(runtime, "lastError", {
        get: () => {
          runtimeLastErrorReads += 1;
          return undefined;
        },
      });
      Object.assign(globalThis, {
        chrome: {
          tabs: {
            query: () => Promise.resolve([{ id: activeTabId }]),
            connect: (tabId: number) => {
              const connection = { tabId, disconnected: false };
              const disconnectListeners: (() => void)[] = [];
              panelConnections.push(connection);
              panelDisconnectListeners.push(disconnectListeners);
              return {
                disconnect: () => {
                  connection.disconnected = true;
                },
                onDisconnect: {
                  addListener: (listener: () => void) =>
                    disconnectListeners.push(listener),
                },
              };
            },
            onActivated: {
              addListener: (listener: (info: { tabId: number }) => void) => {
                activatedListener = listener;
              },
              removeListener: () => {
                activatedListener = undefined;
              },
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
          runtime,
        },
        __phPanelConnections: panelConnections,
        __phActivateTab: (tabId: number) => {
          activeTabId = tabId;
          activatedListener?.({ tabId });
        },
        __phDisconnectLastPanel: () => {
          for (const listener of panelDisconnectListeners.at(-1) ?? [])
            listener();
        },
        __phRuntimeLastErrorReads: () => runtimeLastErrorReads,
        __phSetDiscoveryInProgress: () => {
          snapshot = {
            ...snapshot,
            files: Array.from({ length: 20 }, (_, index) => ({
              path: `src/file-${String(index + 1)}.ts`,
              viewed: false,
              generated: false,
            })),
            totalCount: 43,
            discovering: true,
          };
        },
        __phSetDiscoveryComplete: () => {
          snapshot = {
            ...snapshot,
            files: [
              { path: "src/example.ts", viewed: false, generated: false },
              { path: "dist/example.js", viewed: false, generated: true },
            ],
            totalCount: 2,
            discovering: false,
          };
        },
      });
    });
    await page.goto(`http://127.0.0.1:${String(address.port)}/panel.html`);
    await expect(
      page.getByRole("heading", { name: "PatchHarbour" }),
    ).toBeVisible();
    await expect(page.getByText("2/2 files discovered")).toBeVisible();
    await expect(
      page.getByText("Actions affect discovered files only."),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Mark viewed" }).first(),
    ).toBeEnabled();
    if (process.env.PATCHHARBOUR_CAPTURE_STORE_ASSETS === "1") {
      const assetDirectory = resolve(import.meta.dirname, "../../store-assets");
      await mkdir(assetDirectory, { recursive: true });
      await page.setViewportSize({ width: 640, height: 400 });
      await page.evaluate(() =>
        (
          globalThis as typeof globalThis & {
            __phSetDiscoveryInProgress: () => void;
          }
        ).__phSetDiscoveryInProgress(),
      );
      await expect(page.getByText("20/43 files discovered")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Mark viewed" }).first(),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Show viewed" }),
      ).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "Ignore whitespace" }),
      ).toBeEnabled();
      await page.screenshot({
        path: resolve(assetDirectory, "discovery-progress-640x400.png"),
      });
      await page.evaluate(() =>
        (
          globalThis as typeof globalThis & {
            __phSetDiscoveryComplete: () => void;
          }
        ).__phSetDiscoveryComplete(),
      );
      await expect(page.getByText("2/2 files discovered")).toBeVisible();
      await page
        .getByRole("heading", { name: "Generated files" })
        .evaluate((element) => element.closest("section")?.scrollIntoView());
      await page.waitForTimeout(100);
      await page.screenshot({
        path: resolve(assetDirectory, "generated-actions-640x400.png"),
      });
      await page
        .getByRole("heading", { name: "Match files" })
        .evaluate((element) => element.closest("section")?.scrollIntoView());
      await page.waitForTimeout(100);
      await page.screenshot({
        path: resolve(assetDirectory, "patterns-640x400.png"),
      });

      const promo = await browser.newPage();
      await promo.setViewportSize({ width: 440, height: 280 });
      await promo.setContent(
        `<style>html,body{margin:0;width:100%;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:22px;color:#fff;background:linear-gradient(145deg,#071426,#0969da)}img{width:92px;height:92px}h1{margin:0;font-size:38px;letter-spacing:-1px}p{margin:8px 0 0;color:#dbeafe;font-size:17px}</style><main><img src="http://127.0.0.1:${String(address.port)}/icons/icon-128.png"><div><h1>PatchHarbour</h1><p>Bring changed files safely into port.</p></div></main>`,
      );
      await promo.screenshot({
        path: resolve(assetDirectory, "small-promo-440x280.png"),
      });
      await promo.close();
    }
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __phPanelConnections: { tabId: number }[];
              }
            ).__phPanelConnections[0]?.tabId,
        ),
      )
      .toBe(1);
    await page.evaluate(() =>
      (
        globalThis as typeof globalThis & {
          __phActivateTab: (tabId: number) => void;
        }
      ).__phActivateTab(2),
    );
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                __phPanelConnections: {
                  tabId: number;
                  disconnected: boolean;
                }[];
              }
            ).__phPanelConnections,
        ),
      )
      .toEqual([
        { tabId: 1, disconnected: true },
        { tabId: 2, disconnected: false },
      ]);
    await page.evaluate(() =>
      (
        globalThis as typeof globalThis & {
          __phDisconnectLastPanel: () => void;
        }
      ).__phDisconnectLastPanel(),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            globalThis as typeof globalThis & {
              __phRuntimeLastErrorReads: () => number;
            }
          ).__phRuntimeLastErrorReads(),
        ),
      )
      .toBe(1);
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (
                globalThis as typeof globalThis & {
                  __phPanelConnections: { tabId: number }[];
                }
              ).__phPanelConnections.length,
          ),
        { timeout: 3_000 },
      )
      .toBe(3);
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
