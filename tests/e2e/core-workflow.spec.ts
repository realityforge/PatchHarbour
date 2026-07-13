import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

type Request = Record<string, unknown> & { type: string };
type Response = Record<string, unknown> & { type: string };

const fixture = readFileSync(
  resolve(import.meta.dirname, "../fixtures/github-pr-changes.html"),
  "utf8",
);
const virtualizedFixture = readFileSync(
  resolve(import.meta.dirname, "../fixtures/github-pr-virtualized.html"),
  "utf8",
);

const assetOrigin = "https://patchharbour.test";

async function loadContent(
  page: Page,
  html = fixture,
  expectedTotal = 4,
): Promise<void> {
  const dist = resolve(import.meta.dirname, "../../dist");
  await page.route(`${assetOrigin}/**`, (route) => {
    const url = new URL(route.request().url());
    const path = resolve(dist, `.${url.pathname}`);
    return route.fulfill({
      contentType: path.endsWith(".js") ? "text/javascript" : "text/css",
      body: readFileSync(path),
    });
  });
  await page.route("https://github.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.addInitScript(() => {
    type Listener = (
      request: Request,
      sender: object,
      respond: (response: Response) => void,
    ) => boolean;
    const listeners: Listener[] = [];
    const connectListeners: ((port: {
      name: string;
      onDisconnect: { addListener: (listener: () => void) => void };
    }) => void)[] = [];
    const outbound: Response[] = [];
    Object.assign(globalThis, {
      chrome: {
        runtime: {
          onMessage: {
            addListener: (listener: Listener) => listeners.push(listener),
          },
          onConnect: {
            addListener: (listener: (typeof connectListeners)[number]) =>
              connectListeners.push(listener),
          },
          sendMessage: (message: Response) => {
            outbound.push(message);
            return Promise.resolve();
          },
        },
        storage: {
          local: {
            get: () => Promise.resolve({}),
            remove: () => Promise.resolve(),
          },
          sync: {
            get: () =>
              Promise.resolve({
                hideViewed: localStorage.getItem("__hideViewed") === "true",
              }),
            set: (value: { hideViewed?: boolean }) => {
              if (value.hideViewed !== undefined)
                localStorage.setItem("__hideViewed", String(value.hideViewed));
              return Promise.resolve();
            },
          },
        },
      },
      __phSend: (request: Request) =>
        new Promise<Response>((resolveResponse, reject) => {
          const listener = listeners[0];
          if (!listener) return reject(new Error("Content listener missing"));
          listener(request, {}, resolveResponse);
        }),
      __phOutbound: outbound,
      __phConnect: () => {
        const disconnectListeners: (() => void)[] = [];
        const port = {
          name: "patchharbour-panel",
          onDisconnect: {
            addListener: (listener: () => void) =>
              disconnectListeners.push(listener),
          },
        };
        for (const listener of connectListeners) listener(port);
        return () => {
          for (const listener of disconnectListeners) listener();
        };
      },
    });
  });
  await page.goto(
    "https://github.com/acme/widget/pull/7/changes?show-viewed-files=true",
  );
  await page.addScriptTag({ type: "module", url: `${assetOrigin}/content.js` });
  await expect
    .poll(() => send(page, { type: "snapshot-request" }))
    .toMatchObject({
      type: "page-snapshot",
      completeness: "complete",
      totalCount: expectedTotal,
    });
}

function send(page: Page, request: Request): Promise<Response> {
  return page.evaluate((value) => {
    const sendRequest = (
      globalThis as typeof globalThis & {
        __phSend: (request: Request) => Promise<Response>;
      }
    ).__phSend;
    return sendRequest(value);
  }, request);
}

async function snapshot(page: Page): Promise<Response> {
  return send(page, { type: "snapshot-request" });
}

test("discovers, previews, and executes a sanitized pull request", async ({
  page,
}) => {
  await loadContent(page);
  const state = await snapshot(page);
  const preview = await send(page, {
    type: "preview-request",
    operationId: "source",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
    expression: "src/**",
  });
  expect(preview).toMatchObject({
    type: "operation-preview",
    changeCount: 2,
    skippedCount: 0,
  });
  await expect(
    send(page, {
      type: "execute-request",
      operationId: "source",
      routeKey: state.routeKey,
      revision: state.revision,
    }),
  ).resolves.toMatchObject({
    type: "operation-progress",
    completed: 2,
    total: 2,
    done: true,
    failures: [],
  });
  expect(await page.locator('button[aria-label="Viewed"]').count()).toBe(3);
  await expect(page.locator("#diff-source button")).toHaveAttribute(
    "aria-label",
    "Viewed",
  );
  await expect(page.locator("#diff-test button")).toHaveAttribute(
    "aria-label",
    "Viewed",
  );
});

test("accepts a viewed file disappearing when viewed files are hidden", async ({
  page,
}) => {
  await loadContent(page);
  await page.evaluate(() =>
    history.replaceState({}, "", "?show-viewed-files=false"),
  );
  const state = await snapshot(page);
  await expect(
    send(page, {
      type: "preview-request",
      operationId: "hidden-viewed",
      routeKey: state.routeKey,
      revision: state.revision,
      desiredState: "viewed",
      expression: "src/app.ts",
    }),
  ).resolves.toMatchObject({ changeCount: 1 });
  await page.locator("#diff-source button").evaluate((button) => {
    button.addEventListener("click", () => button.closest("section")?.remove());
  });

  await expect(
    send(page, { type: "execute-request", operationId: "hidden-viewed" }),
  ).resolves.toMatchObject({
    completed: 1,
    total: 1,
    done: true,
    failures: [],
  });
  await expect(page.locator("#diff-source")).toHaveCount(0);
  await expect(page.locator("#diff-generated button")).toHaveAttribute(
    "aria-label",
    "Not Viewed",
  );
  await expect(page.locator("#diff-docs button")).toHaveAttribute(
    "aria-label",
    "Viewed",
  );
  await expect(page.locator("#diff-test button")).toHaveAttribute(
    "aria-label",
    "Not Viewed",
  );
});

test("limits generated operations and reports partial and total failures", async ({
  page,
}) => {
  await loadContent(page);
  let state = await snapshot(page);
  const generated = await send(page, {
    type: "preview-request",
    operationId: "generated",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
    generatedOnly: true,
  });
  expect(generated).toMatchObject({ changeCount: 1 });

  await page.locator("#diff-generated button").evaluate((button) => {
    (button as HTMLButtonElement).click = () => {
      throw new Error("generated rejected");
    };
  });
  await expect(
    send(page, { type: "execute-request", operationId: "generated" }),
  ).resolves.toMatchObject({
    completed: 1,
    failures: ["generated rejected"],
  });

  state = await snapshot(page);
  const all = await send(page, {
    type: "preview-request",
    operationId: "all",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
  });
  expect(all).toMatchObject({ changeCount: 3 });
  await page
    .locator('button[aria-label="Not Viewed"]')
    .evaluateAll((buttons) => {
      for (const button of buttons.slice(0, 2))
        (button as HTMLButtonElement).click = () => {
          throw new Error("mutation rejected");
        };
    });
  await expect(
    send(page, { type: "execute-request", operationId: "all" }),
  ).resolves.toMatchObject({
    completed: 3,
    failures: ["mutation rejected", "mutation rejected"],
  });

  state = await snapshot(page);
  const none = await send(page, {
    type: "preview-request",
    operationId: "none",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "unviewed",
  });
  expect(none).toMatchObject({ changeCount: 2 });
  await page.locator('button[aria-label="Viewed"]').evaluateAll((buttons) => {
    for (const button of buttons)
      (button as HTMLButtonElement).click = () => {
        throw new Error("mutation rejected");
      };
  });
  await expect(
    send(page, { type: "execute-request", operationId: "none" }),
  ).resolves.toMatchObject({
    completed: 2,
    failures: ["mutation rejected", "mutation rejected"],
  });
});

test("cancels after the current file and rejects stale rapid-route plans", async ({
  page,
}) => {
  await loadContent(page);
  let state = await snapshot(page);
  await send(page, {
    type: "preview-request",
    operationId: "cancel",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
    expression: "src/**",
  });
  await page.locator("#diff-source button").evaluate((button) => {
    const originalClick = (button as HTMLButtonElement).click.bind(button);
    (button as HTMLButtonElement).click = () => {
      setTimeout(() => {
        void (
          globalThis as typeof globalThis & {
            __phSend: (request: Request) => Promise<Response>;
          }
        ).__phSend({
          type: "cancel-request",
          operationId: "cancel",
        });
      }, 0);
      setTimeout(originalClick, 20);
    };
  });
  const cancelled = await send(page, {
    type: "execute-request",
    operationId: "cancel",
  });
  expect(cancelled).toMatchObject({
    done: true,
    cancelled: true,
    completed: 1,
  });

  state = await snapshot(page);
  await send(page, {
    type: "preview-request",
    operationId: "stale",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "unviewed",
  });
  await page.evaluate(() => {
    history.pushState({}, "", "/acme/widget/pull/8/changes");
    dispatchEvent(new PopStateEvent("popstate"));
    history.pushState({}, "", "/acme/widget/pull/9/changes");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect
    .poll(() => snapshot(page))
    .toMatchObject({
      routeKey: "acme/widget/pull/9/changes",
    });
  await expect(
    send(page, { type: "execute-request", operationId: "stale" }),
  ).resolves.toMatchObject({ failures: ["The page changed. Preview again."] });
});

test("applies filter and whitespace navigation contracts", async ({ page }) => {
  await loadContent(page);
  await page.waitForURL(/show-viewed-files=true/);
  await page.addScriptTag({
    type: "module",
    url: `${assetOrigin}/content.js?reload=filter`,
  });
  await expect
    .poll(() => snapshot(page))
    .toMatchObject({
      type: "page-snapshot",
    });
  await send(page, { type: "filter-request", desired: true }).catch(
    () => undefined,
  );
  await page.waitForURL(/show-viewed-files=false/);

  // Navigation destroys the fixture's content context; reload it as Chrome does.
  await page.addScriptTag({
    type: "module",
    url: `${assetOrigin}/content.js?reload=1`,
  });
  await send(page, { type: "whitespace-request", desired: true }).catch(
    () => undefined,
  );
  await page.waitForURL(/w=1/);
  expect(page.url()).toContain("show-viewed-files=false");
});

test("hides the opener until every panel connection closes", async ({
  page,
}) => {
  await loadContent(page);
  const opener = page.locator("#patchharbour-open");
  await expect(opener).toBeVisible();
  await page.evaluate(() => {
    const connect = (
      globalThis as typeof globalThis & { __phConnect: () => () => void }
    ).__phConnect;
    Object.assign(globalThis, {
      __closeFirst: connect(),
      __closeSecond: connect(),
    });
  });
  await expect(opener).toBeHidden();
  await page.evaluate(() =>
    (
      globalThis as typeof globalThis & { __closeFirst: () => void }
    ).__closeFirst(),
  );
  await expect(opener).toBeHidden();
  await page.evaluate(() =>
    (
      globalThis as typeof globalThis & { __closeSecond: () => void }
    ).__closeSecond(),
  );
  await expect(opener).toBeVisible();
});

test("mounts and mutates replaced virtualized regions by exact path", async ({
  page,
}) => {
  await loadContent(page, virtualizedFixture, 2);
  await page.waitForTimeout(200);
  const state = await snapshot(page);
  expect(state.files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: "src/top.ts" }),
      expect.objectContaining({ path: "src/bottom.ts" }),
    ]),
  );
  await send(page, {
    type: "preview-request",
    operationId: "virtualized",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
    expression: "src/**",
  });
  await expect(
    send(page, { type: "execute-request", operationId: "virtualized" }),
  ).resolves.toMatchObject({ completed: 2, failures: [] });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator("a[title='src/top.ts']")).toBeVisible();
  await expect(page.locator("main button")).toHaveAttribute(
    "aria-label",
    "Viewed",
  );
  await page.evaluate(() => scrollTo(0, 1200));
  await expect(page.locator("a[title='src/bottom.ts']")).toBeVisible();
  await expect(page.locator("main button")).toHaveAttribute(
    "aria-label",
    "Viewed",
  );
});

test("rebuilds generated identity after a same-route DOM revision", async ({
  page,
}) => {
  await loadContent(page);
  const before = await snapshot(page);
  expect(
    (before.files as { generated: boolean }[]).filter((file) => file.generated),
  ).toHaveLength(1);

  await page
    .locator("#diff-generated .Label")
    .evaluate((element) => element.remove());
  await expect
    .poll(async () => (await snapshot(page)).revision)
    .toBeGreaterThan(before.revision as number);
  await expect
    .poll(
      async () =>
        ((await snapshot(page)).files as { generated: boolean }[]).filter(
          (file) => file.generated,
        ).length,
    )
    .toBe(0);

  const after = await snapshot(page);
  await expect(
    send(page, {
      type: "preview-request",
      operationId: "generated-after-revision",
      routeKey: after.routeKey,
      revision: after.revision,
      desiredState: "viewed",
      generatedOnly: true,
    }),
  ).resolves.toMatchObject({ changeCount: 0 });
});
