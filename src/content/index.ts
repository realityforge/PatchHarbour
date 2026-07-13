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
  findViewedControl,
  readTotalFileCount,
  readHideViewed,
  readWhitespaceIgnored,
  setFileViewed,
  setHideViewed,
  setWhitespaceIgnored,
} from "../github/adapter";
import { loadHideViewed, saveHideViewed } from "../platform/storage";
import { sweepVirtualizedFiles } from "./discovery";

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
let initializationGeneration = 0;
let discoveryPromise: Promise<void> | null = null;
let panelConnections = 0;
let viewedClickListenerInstalled = false;

async function filterOverride(
  desired?: boolean | null,
): Promise<boolean | null> {
  const response = (await chrome.runtime.sendMessage({
    type: desired === undefined ? "get-filter-override" : "set-filter-override",
    routeKey,
    ...(desired !== undefined && { desired }),
  })) as { type?: string; desired?: boolean | null } | undefined;
  return response?.type === "filter-override-result"
    ? (response.desired ?? null)
    : null;
}

async function mountViewedFile(
  path: string,
  generation: number,
): Promise<void> {
  if (findViewedControl(document, path)) return;
  let mounted = false;
  const result = await sweepVirtualizedFiles({
    collect: () => {
      mounted = findViewedControl(document, path) !== null;
      return mounted ? 1 : 0;
    },
    isComplete: () => mounted,
    isCurrent: () => generation === initializationGeneration,
    readScrollHeight: () => document.documentElement.scrollHeight,
    readViewportHeight: () => window.innerHeight,
    readScrollY: () => window.scrollY,
    scrollTo: (top) => window.scrollTo({ top }),
    settle: () =>
      new Promise((resolve) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => resolve()),
        ),
      ),
    restoreScroll: false,
  });
  if (result !== "complete" || !findViewedControl(document, path))
    throw new Error(`GitHub did not render the Viewed control for ${path}`);
}

void chrome.storage.local
  .get(null)
  .then((stored) => {
    const legacyKeys = Object.keys(stored).filter((key) =>
      key.startsWith("generated-files:"),
    );
    if (legacyKeys.length > 0) return chrome.storage.local.remove(legacyKeys);
  })
  .catch(() => undefined);

function fingerprint(): string {
  const discovery = discoverFiles(document);
  return JSON.stringify([
    discovery.completeness,
    discovery.files.map((file) => [file.path, file.viewed, file.generated]),
  ]);
}

function visibleFilesFingerprint(
  files: readonly DiscoveredFile[],
  excludedPath: string,
): string {
  return JSON.stringify(
    files
      .filter((file) => file.path !== excludedPath)
      .map((file) => [file.path, file.viewed, file.generated])
      .sort(([left], [right]) => String(left).localeCompare(String(right))),
  );
}

function installViewedClickReconciliation(): void {
  if (viewedClickListenerInstalled) return;
  viewedClickListenerInstalled = true;
  document.addEventListener(
    "click",
    (event) => {
      if (executing || discovering || !(event.target instanceof Node)) return;
      const before = discoverFiles(document).files;
      const clicked = before.find((file) => {
        const control = findViewedControl(document, file.path);
        return (
          control?.contains(event.target as Node) ||
          (control instanceof HTMLInputElement &&
            [...(control.labels ?? [])].some((label) =>
              label.contains(event.target as Node),
            ))
        );
      });
      if (!clicked) return;
      const generation = initializationGeneration;
      window.setTimeout(() => {
        if (executing || discovering || generation !== initializationGeneration)
          return;
        const after = discoverFiles(document).files;
        if (
          visibleFilesFingerprint(before, clicked.path) !==
          visibleFilesFingerprint(after, clicked.path)
        )
          return;
        const observed = after.find((file) => file.path === clicked.path);
        const updated =
          observed && observed.viewed !== clicked.viewed
            ? observed
            : !observed && filterObserved === true && !clicked.viewed
              ? { ...clicked, viewed: true }
              : null;
        if (!updated) return;
        for (const file of after) {
          discoveredFiles.set(file.path, file);
          if (file.generated) generatedPaths.add(file.path);
        }
        discoveredFiles.set(updated.path, updated);
        if (updated.generated) generatedPaths.add(updated.path);
        revision += 1;
        plan = null;
        discoveryFingerprint = fingerprint();
      }, 50);
    },
    true,
  );
}

function snapshot(): PageSnapshot {
  const discovery = discoverFiles(document);
  for (const file of discovery.files) {
    discoveredFiles.set(file.path, file);
    if (file.generated) generatedPaths.add(file.path);
  }
  const totalCount = readTotalFileCount(document);
  const accumulatedFiles = [...discoveredFiles.values()];
  const completeness =
    discovery.completeness === "unsupported"
      ? "unsupported"
      : totalCount !== null
        ? accumulatedFiles.length >= totalCount
          ? "complete"
          : "partial"
        : discovery.completeness;
  return {
    type: "page-snapshot",
    routeKey,
    revision,
    completeness,
    files: accumulatedFiles.map((file) => ({
      ...file,
      generated: file.generated || generatedPaths.has(file.path),
    })),
    totalCount,
    discovering,
    whitespaceIgnored: readWhitespaceIgnored(document.location.href),
    filter: {
      desired: false,
      observed: filterObserved,
      status: filterStatus,
    },
  };
}

async function discoverAllFiles(generation: number): Promise<void> {
  discovering = true;
  const collect = () => {
    for (const file of discoverFiles(document).files) {
      discoveredFiles.set(file.path, file);
      if (file.generated) generatedPaths.add(file.path);
    }
    return discoveredFiles.size;
  };
  try {
    const totalCount = readTotalFileCount(document);
    await sweepVirtualizedFiles({
      collect,
      isComplete: () =>
        totalCount !== null && discoveredFiles.size >= totalCount,
      isCurrent: () => generation === initializationGeneration,
      readScrollHeight: () => document.documentElement.scrollHeight,
      readViewportHeight: () => window.innerHeight,
      readScrollY: () => window.scrollY,
      scrollTo: (top) => window.scrollTo({ top }),
      settle: () =>
        new Promise((resolve) =>
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => resolve()),
          ),
        ),
    });
  } finally {
    discovering = false;
    if (generation === initializationGeneration)
      discoveryFingerprint = fingerprint();
  }
}

function startDiscovery(generation: number): void {
  void (async () => {
    await discoveryPromise;
    if (generation !== initializationGeneration) return;
    const current = discoverAllFiles(generation);
    discoveryPromise = current;
    try {
      await current;
    } finally {
      if (discoveryPromise === current) discoveryPromise = null;
    }
  })();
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
  button.hidden = panelConnections > 0;
  document.body.append(button);
}

function updateOpenerVisibility(): void {
  const opener = document.getElementById("patchharbour-open");
  if (opener) opener.hidden = panelConnections > 0;
}

async function initialize(generation: number): Promise<void> {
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
  routeKey = route.key;
  discoveredFiles.clear();
  generatedPaths = new Set();
  revision += 1;
  plan = null;
  installOpener();
  installViewedClickReconciliation();
  const desired = await loadHideViewed();
  if (generation !== initializationGeneration) return;
  const override = await filterOverride();
  if (generation !== initializationGeneration) return;
  const applied = await setHideViewed(document, override ?? desired);
  if (generation !== initializationGeneration) return;
  filterObserved = await readHideViewed(document);
  if (generation !== initializationGeneration) return;
  filterStatus =
    filterObserved === null ? "unsupported" : applied ? "ready" : "failed";
  discoveryFingerprint = fingerprint();
  startDiscovery(generation);
  if (!observer) {
    let timer = 0;
    observer = new MutationObserver(() => {
      if (!executing && !discovering) {
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (executing || discovering) return;
          const next = fingerprint();
          if (next !== discoveryFingerprint) {
            discoveryFingerprint = next;
            discoveredFiles.clear();
            generatedPaths = new Set();
            revision += 1;
            plan = null;
            startDiscovery(initializationGeneration);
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
        await filterOverride(null);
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
      if (request.type === "operational-filter-request") {
        await filterOverride(request.desired);
        const desired = request.desired ?? (await loadHideViewed());
        const ok = await setHideViewed(document, desired);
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
      if (request.type === "whitespace-request") {
        const ok = setWhitespaceIgnored(document, request.desired);
        respond({
          type: "whitespace-result",
          ok,
          ...(!ok && { error: "GitHub did not update the whitespace view." }),
        });
        return;
      }
      if (request.type === "cancel-request") {
        const accepted = executing && plan?.operationId === request.operationId;
        if (accepted) cancelled.add(request.operationId);
        respond({
          type: "cancel-result",
          operationId: request.operationId,
          accepted,
        });
        return;
      }
      if (request.type === "preview-request") {
        if (executing) {
          respond({
            type: "operation-preview",
            operationId: request.operationId,
            changeCount: 0,
            skippedCount: 0,
            requiresConfirmation: false,
            error: "Another bulk operation is already running.",
          });
          return;
        }
        const current = snapshot();
        const hiddenFilesAreAlreadyViewed =
          request.desiredState === "viewed" && current.filter.observed === true;
        if (
          current.discovering ||
          (current.completeness !== "complete" && !hiddenFilesAreAlreadyViewed)
        ) {
          respond({
            type: "operation-preview",
            operationId: request.operationId,
            changeCount: 0,
            skippedCount: 0,
            requiresConfirmation: false,
            error: "Wait for PatchHarbour to discover every changed file.",
          });
          return;
        }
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
        if (executing) {
          respond({
            type: "operation-progress",
            operationId: request.operationId,
            completed: 0,
            total: 0,
            done: true,
            failures: ["Another bulk operation is already running."],
          });
          return;
        }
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
        let invalidated = false;
        const previousScroll = window.scrollY;
        executing = true;
        try {
          for (const mutation of executionPlan.mutations) {
            if (cancelled.has(executionPlan.operationId)) break;
            if (!isPlanCurrent(executionPlan, snapshot())) {
              invalidated = true;
              break;
            }
            try {
              await mountViewedFile(mutation.path, initializationGeneration);
              await setFileViewed(
                document,
                mutation.path,
                mutation.desiredState,
              );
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
        } finally {
          window.scrollTo({ top: previousScroll });
          executing = false;
          discoveryFingerprint = fingerprint();
          revision += 1;
        }
        const wasCancelled =
          cancelled.delete(executionPlan.operationId) || invalidated;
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
        type: "request-error",
        requestType: request.type,
        code: "unexpected-error",
        message: error instanceof Error ? error.message : String(error),
      });
    });
    return true;
  },
);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "patchharbour-panel") return;
  panelConnections += 1;
  updateOpenerVisibility();
  port.onDisconnect.addListener(() => {
    panelConnections = Math.max(0, panelConnections - 1);
    updateOpenerVisibility();
  });
});

const initializeForNavigation = () => {
  const generation = ++initializationGeneration;
  void initialize(generation).catch(() => {
    observer?.disconnect();
    document.getElementById("patchharbour-open")?.remove();
  });
};
document.addEventListener("turbo:load", initializeForNavigation);
window.addEventListener("popstate", initializeForNavigation);
initializeForNavigation();
