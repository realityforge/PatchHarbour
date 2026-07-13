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
      const savedPatterns = {
        version: 1,
        patterns: [
          { id: "docs", name: "Documentation", expression: "docs/**" },
        ],
      };
      const snapshot = {
        type: "page-snapshot",
        routeKey: "realityforge/braid/pull/8/changes",
        revision: 1,
        completeness: "complete",
        files: [{ path: "src/example.ts", viewed: false, generated: false }],
        totalCount: 43,
        discovering: true,
        filter: { desired: false, observed: false, status: "ready" },
      };
      Object.assign(globalThis, {
        chrome: {
          tabs: {
            query: () => Promise.resolve([{ id: 1 }]),
            sendMessage: (_id: number, request: { type: string }) =>
              Promise.resolve(
                request.type === "snapshot-request"
                  ? snapshot
                  : { type: "filter-result", ok: true },
              ),
          },
          storage: {
            sync: {
              get: () => Promise.resolve({ savedPatterns }),
              set: () => Promise.resolve(),
            },
            onChanged: {
              addListener: () => undefined,
              removeListener: () => undefined,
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
  } finally {
    await browser.close();
    server.close();
  }
});
