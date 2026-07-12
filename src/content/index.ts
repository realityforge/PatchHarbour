import type {
  ContentRequest,
  ContentResponse,
  PageSnapshot,
} from "../domain/messages";
import {
  isPlanCurrent,
  planViewedState,
  type DiscoveredFile,
  type MutationPlan,
} from "../domain/operation";
import { compilePathPattern } from "../domain/pattern";
import { parsePullRequestRoute } from "../domain/pull-request-route";
import {
  discoverFiles,
  readTotalFileCount,
  readHideViewed,
  setFileViewed,
  setHideViewed,
} from "../github/adapter";
import { loadHideViewed, saveHideViewed } from "../platform/storage";

let revision = 0;
let routeKey = "";
let plan: MutationPlan | null = null;
const cancelled = new Set<string>();
let observer: MutationObserver | null = null;
let filterObserved: boolean | null = null;
let filterStatus: "ready" | "unsupported" | "failed" = "unsupported";
let discoveryFingerprint = "";
let executing = false;
let generatedPaths = new Set<string>();
const discoveredFiles = new Map<string, DiscoveredFile>();
let discovering = false;

function generatedCacheKey(): string {
  return `generated-files:${routeKey}`;
}

function fingerprint(): string {
  const discovery = discoverFiles(document);
  return JSON.stringify([
    discovery.completeness,
    discovery.files.map((file) => [file.path, file.viewed, file.generated]),
  ]);
}

function snapshot(): PageSnapshot {
  const discovery = discoverFiles(document);
  let cacheChanged = false;
  for (const file of discovery.files) {
    discoveredFiles.set(file.path, file);
    if (file.generated && !generatedPaths.has(file.path)) {
      generatedPaths.add(file.path);
      cacheChanged = true;
    }
  }
  if (cacheChanged)
    void chrome.storage.local.set({
      [generatedCacheKey()]: [...generatedPaths],
    });
  return {
    type: "page-snapshot",
    routeKey,
    revision,
    completeness: discovery.completeness,
    files: [...discoveredFiles.values()].map((file) => ({
      ...file,
      generated: file.generated || generatedPaths.has(file.path),
    })),
    totalCount: readTotalFileCount(document),
    discovering,
    filter: {
      desired: false,
      observed: filterObserved,
      status: filterStatus,
    },
  };
}

async function discoverAllFiles(): Promise<void> {
  if (discovering) return;
  discovering = true;
  const previousScroll = window.scrollY;
  const regions = [
    ...document.querySelectorAll<HTMLElement>(
      '[data-testid="progressive-diffs-list"] [role="region"][id^="diff-"]',
    ),
  ];
  try {
    for (const region of regions) {
      region.scrollIntoView({ block: "center" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const file of discoverFiles(document).files)
        discoveredFiles.set(file.path, file);
    }
  } finally {
    window.scrollTo({ top: previousScroll });
    discovering = false;
    discoveryFingerprint = fingerprint();
  }
}

function installOpener(): void {
  if (document.getElementById("patchharbour-open")) return;
  const button = document.createElement("button");
  button.id = "patchharbour-open";
  button.type = "button";
  button.textContent = "⚓ Open PatchHarbour";
  button.style.cssText =
    "position:fixed;right:20px;bottom:20px;z-index:9999;border:1px solid #1f6feb;border-radius:9px;padding:8px 12px;background:#0969da;color:white;font:600 13px system-ui;box-shadow:0 4px 16px #0003;cursor:pointer";
  button.addEventListener("click", () => {
    try {
      void chrome.runtime.sendMessage({ type: "open-panel" }).catch(() => {
        button.remove();
      });
    } catch {
      button.remove();
    }
  });
  document.body.append(button);
}

async function initialize(): Promise<void> {
  const route = parsePullRequestRoute(location.href);
  if (!route) {
    try {
      void chrome.runtime
        .sendMessage({ type: "route-state", supported: false })
        .catch(() => undefined);
    } catch {
      // The extension was reloaded; the stale content context will be removed.
    }
    revision += 1;
    routeKey = "";
    generatedPaths = new Set();
    discoveredFiles.clear();
    plan = null;
    executing = false;
    observer?.disconnect();
    observer = null;
    document.getElementById("patchharbour-open")?.remove();
    return;
  }
  void chrome.runtime
    .sendMessage({ type: "route-state", supported: true })
    .catch(() => undefined);
  if (route.key !== routeKey) {
    routeKey = route.key;
    discoveredFiles.clear();
    const cached = await chrome.storage.local.get(generatedCacheKey());
    const cachedPaths: unknown = cached[generatedCacheKey()] as unknown;
    generatedPaths = new Set(
      Array.isArray(cachedPaths)
        ? cachedPaths.filter((path): path is string => typeof path === "string")
        : [],
    );
    revision += 1;
    plan = null;
  }
  installOpener();
  const desired = await loadHideViewed();
  const applied = await setHideViewed(document, desired);
  filterObserved = await readHideViewed(document);
  filterStatus =
    filterObserved === null ? "unsupported" : applied ? "ready" : "failed";
  discoveryFingerprint = fingerprint();
  void discoverAllFiles();
  if (!observer) {
    let timer = 0;
    observer = new MutationObserver(() => {
      if (!executing) {
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          const next = fingerprint();
          if (next !== discoveryFingerprint) {
            discoveryFingerprint = next;
            revision += 1;
            plan = null;
          }
        }, 100);
      }
    });
    observer.observe(document.body, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
  }
}

chrome.runtime.onMessage.addListener(
  (
    request: ContentRequest,
    _sender,
    respond: (response: ContentResponse) => void,
  ) => {
    void (async () => {
      if (request.type === "snapshot-request") {
        const current = snapshot();
        const desired = await loadHideViewed();
        respond({ ...current, filter: { ...current.filter, desired } });
        return;
      }
      if (request.type === "filter-request") {
        await saveHideViewed(request.desired);
        const ok = await setHideViewed(document, request.desired);
        filterObserved = await readHideViewed(document);
        filterStatus =
          filterObserved === null ? "unsupported" : ok ? "ready" : "failed";
        respond({
          type: "filter-result",
          ok,
          ...(!ok && {
            error: "GitHub's Hide viewed control is not currently available.",
          }),
        });
        return;
      }
      if (request.type === "cancel-request") {
        cancelled.add(request.operationId);
        respond({
          type: "operation-progress",
          operationId: request.operationId,
          completed: 0,
          total: plan?.mutations.length ?? 0,
          done: true,
          cancelled: true,
        });
        return;
      }
      if (request.type === "preview-request") {
        const current = snapshot();
        if (request.routeKey !== current.routeKey) {
          respond({
            type: "operation-preview",
            operationId: request.operationId,
            changeCount: 0,
            skippedCount: 0,
            requiresConfirmation: false,
            error: "The page changed. Refresh the preview.",
          });
          return;
        }
        const compiled = request.expression
          ? compilePathPattern(request.expression)
          : null;
        if (compiled && !compiled.ok) {
          respond({
            type: "operation-preview",
            operationId: request.operationId,
            changeCount: 0,
            skippedCount: 0,
            requiresConfirmation: false,
            error: compiled.error,
          });
          return;
        }
        plan = planViewedState({
          routeKey,
          revision,
          operationId: request.operationId,
          files: current.files,
          desiredState: request.desiredState,
          matches: (file) =>
            (request.generatedOnly ? file.generated : true) &&
            (compiled?.ok ? compiled.matches(file.path) : true),
        });
        respond({
          type: "operation-preview",
          operationId: request.operationId,
          changeCount: plan.mutations.length,
          skippedCount: plan.skippedCount,
          requiresConfirmation: plan.requiresConfirmation,
        });
        return;
      }
      if (request.type === "execute-request") {
        const current = snapshot();
        if (
          !plan ||
          plan.operationId !== request.operationId ||
          !isPlanCurrent(plan, current)
        ) {
          respond({
            type: "operation-progress",
            operationId: request.operationId,
            completed: 0,
            total: 0,
            done: true,
            failures: ["The page changed. Preview again."],
          });
          return;
        }
        const executionPlan = plan;
        const failures: string[] = [];
        let completed = 0;
        executing = true;
        for (const mutation of executionPlan.mutations) {
          if (
            cancelled.has(executionPlan.operationId) ||
            !isPlanCurrent(executionPlan, snapshot())
          )
            break;
          try {
            await setFileViewed(document, mutation.path, mutation.desiredState);
          } catch (error) {
            failures.push(
              error instanceof Error ? error.message : String(error),
            );
          }
          completed += 1;
          void chrome.runtime.sendMessage({
            type: "operation-progress",
            operationId: executionPlan.operationId,
            completed,
            total: executionPlan.mutations.length,
            path: mutation.path,
            done: false,
          } satisfies ContentResponse);
        }
        const wasCancelled =
          cancelled.delete(executionPlan.operationId) ||
          !isPlanCurrent(executionPlan, snapshot());
        executing = false;
        discoveryFingerprint = fingerprint();
        revision += 1;
        respond({
          type: "operation-progress",
          operationId: executionPlan.operationId,
          completed,
          total: executionPlan.mutations.length,
          done: true,
          ...(wasCancelled && { cancelled: true }),
          failures,
        });
        plan = null;
      }
    })().catch((error: unknown) => {
      respond({
        type: "filter-result",
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    });
    return true;
  },
);

let previousUrl = location.href;
setInterval(() => {
  if (location.href !== previousUrl) {
    previousUrl = location.href;
    void initialize().catch(() => {
      observer?.disconnect();
      document.getElementById("patchharbour-open")?.remove();
    });
  }
}, 500);
void initialize().catch(() => {
  document.getElementById("patchharbour-open")?.remove();
});
