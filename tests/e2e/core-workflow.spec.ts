import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  installContentChromeHarness,
  type ContentHarnessControls,
  type HarnessRequest as Request,
  type HarnessResponse as Response,
} from "../support/chrome-harness";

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
  afterInjection?: (page: Page) => Promise<void>,
  expectedRouteKey = "acme/widget/pull/7/changes",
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
  await page.addInitScript(installContentChromeHarness);
  await page.goto(
    "https://github.com/acme/widget/pull/7/changes?show-viewed-files=true",
  );
  await page.addScriptTag({ type: "module", url: `${assetOrigin}/content.js` });
  await afterInjection?.(page);
  await expect
    .poll(() => send(page, { type: "snapshot-request" }))
    .toMatchObject({
      type: "page-snapshot",
      routeKey: expectedRouteKey,
      completeness: "complete",
      totalCount: expectedTotal,
    });
}

function send(page: Page, request: Request): Promise<Response> {
  return page.evaluate((value) => {
    const sendRequest = (
      globalThis as typeof globalThis & ContentHarnessControls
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

test("allows mark viewed from a complete hidden-files sweep", async ({
  page,
}) => {
  await loadContent(page);
  await page.evaluate(() => {
    localStorage.setItem("__hideViewed", "true");
    history.replaceState({}, "", "?show-viewed-files=false");
    document.querySelector("#diff-docs")?.remove();
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect
    .poll(async () => {
      const value = await snapshot(page);
      return {
        count: Array.isArray(value.files) ? value.files.length : 0,
        discovering: value.discovering,
      };
    })
    .toEqual({ count: 3, discovering: false });
  const state = await snapshot(page);
  expect(state).toMatchObject({
    completeness: "partial",
    totalCount: 4,
    discovering: false,
    filter: { desired: true, observed: true },
  });

  await expect(
    send(page, {
      type: "preview-request",
      operationId: "hidden-mark-viewed",
      routeKey: state.routeKey,
      revision: state.revision,
      desiredState: "viewed",
      expression: "src/**",
    }),
  ).resolves.toMatchObject({
    type: "operation-preview",
    changeCount: 2,
  });
  await expect(
    send(page, {
      type: "preview-request",
      operationId: "hidden-mark-unviewed",
      routeKey: state.routeKey,
      revision: state.revision,
      desiredState: "unviewed",
      expression: "src/**",
    }),
  ).resolves.toMatchObject({
    type: "operation-preview",
    error: "Wait for PatchHarbour to discover every changed file.",
  });
});

test("reconciles a manual viewed click without restarting discovery", async ({
  page,
}) => {
  await loadContent(page);
  await page.evaluate(() => {
    localStorage.setItem("__hideViewed", "true");
    history.replaceState({}, "", "?show-viewed-files=false");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect
    .poll(async () => {
      const value = await snapshot(page);
      const filter = value.filter;
      return {
        count: Array.isArray(value.files) ? value.files.length : 0,
        discovering: value.discovering,
        observed:
          typeof filter === "object" && filter !== null && "observed" in filter
            ? filter.observed
            : undefined,
      };
    })
    .toEqual({ count: 4, discovering: false, observed: true });
  await page.evaluate(() => {
    const state = globalThis as typeof globalThis & { __scrollCount?: number };
    state.__scrollCount = 0;
    const nativeScrollTo = scrollTo.bind(globalThis);
    globalThis.scrollTo = ((
      first?: number | ScrollToOptions,
      second?: number,
    ) => {
      state.__scrollCount = (state.__scrollCount ?? 0) + 1;
      if (typeof first === "number") nativeScrollTo(first, second ?? 0);
      else nativeScrollTo(first);
    }) as typeof scrollTo;
    document
      .querySelector("#diff-source button")
      ?.addEventListener("click", () =>
        document.querySelector("#diff-source")?.remove(),
      );
  });

  await page.locator("#diff-source button").click();
  await expect
    .poll(async () => {
      const value = await snapshot(page);
      const files: unknown[] = Array.isArray(value.files) ? value.files : [];
      return files.some((file) => {
        if (typeof file !== "object" || file === null) return false;
        const candidate = file as Record<string, unknown>;
        return candidate.path === "src/app.ts" && candidate.viewed === true;
      });
    })
    .toBe(true);
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(
      () =>
        (globalThis as typeof globalThis & { __scrollCount?: number })
          .__scrollCount,
    ),
  ).toBe(0);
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

test("discovers and mutates many recycled virtualized windows", async ({
  page,
}) => {
  await loadContent(page, virtualizedFixture, 8);
  const state = await snapshot(page);
  const expectedPaths = [
    "src/api/client.ts",
    "src/api/types.ts",
    "src/components/header.tsx",
    "src/components/footer.tsx",
    "src/domain/review.ts",
    "src/domain/review.test.ts",
    "docs/review-workflow.md",
    "scripts/check-release.mjs",
  ];
  expect(
    (state.files as { path: string }[]).map(({ path }) => path).sort(),
  ).toEqual([...expectedPaths].sort());
  expect(state).toMatchObject({ completeness: "complete", totalCount: 8 });
  await send(page, {
    type: "preview-request",
    operationId: "virtualized",
    routeKey: state.routeKey,
    revision: state.revision,
    desiredState: "viewed",
    expression: "**",
  });
  await expect(
    send(page, { type: "execute-request", operationId: "virtualized" }),
  ).resolves.toMatchObject({ completed: 8, total: 8, failures: [] });

  const visits = await page.evaluate(() =>
    (
      globalThis as typeof globalThis & {
        __virtualizer: { visits: () => Record<string, number> };
      }
    ).__virtualizer.visits(),
  );
  expect(Object.keys(visits)).toHaveLength(4);
  expect(Object.values(visits).every((count) => count > 1)).toBe(true);

  for (const [index, path] of expectedPaths.entries()) {
    await page.evaluate((top) => scrollTo(0, top), Math.floor(index / 2) * 700);
    await expect(page.locator(`a[title='${path}']`)).toBeVisible();
    await expect(
      page
        .locator(`a[title='${path}']`)
        .locator("xpath=ancestor::section//button"),
    ).toHaveAttribute("aria-label", "Viewed");
  }
});

test("abandons a virtualized sweep when the review route changes", async ({
  page,
}) => {
  await loadContent(
    page,
    virtualizedFixture,
    8,
    async (fixturePage) => {
      await fixturePage.evaluate(async () => {
        await (
          globalThis as typeof globalThis & {
            __virtualizer: { sweepStarted: Promise<void> };
          }
        ).__virtualizer.sweepStarted;
        history.pushState(
          {},
          "",
          "/acme/widget/pull/8/changes?show-viewed-files=true",
        );
        (
          globalThis as typeof globalThis & {
            __virtualizer: { markRouteChange: () => void };
          }
        ).__virtualizer.markRouteChange();
        dispatchEvent(new PopStateEvent("popstate"));
      });
    },
    "acme/widget/pull/8/changes",
  );

  const state = await snapshot(page);
  expect(state).toMatchObject({
    routeKey: "acme/widget/pull/8/changes",
    completeness: "complete",
    totalCount: 8,
  });
  expect(state.files as { path: string }[]).toHaveLength(8);
  const scrollsAfterRouteChange = await page.evaluate(() =>
    (
      globalThis as typeof globalThis & {
        __virtualizer: { scrollsAfterRouteChange: () => number[] };
      }
    ).__virtualizer.scrollsAfterRouteChange(),
  );
  expect(scrollsAfterRouteChange[0]).toBe(0);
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
