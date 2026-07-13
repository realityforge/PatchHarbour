import type {
  DiscoveryCompleteness,
  DiscoveredFile,
  DesiredViewedState,
} from "../domain/operation";

export interface GithubDiscovery {
  readonly files: readonly DiscoveredFile[];
  readonly completeness: DiscoveryCompleteness;
}
export function readWhitespaceIgnored(value: string | URL): boolean {
  const url = typeof value === "string" ? new URL(value) : value;
  return url.searchParams.get("w") === "1";
}
export function urlWithWhitespaceIgnored(
  value: string | URL,
  desired: boolean,
): URL {
  const url = new URL(value);
  if (desired) url.searchParams.set("w", "1");
  else url.searchParams.delete("w");
  return url;
}
export function setWhitespaceIgnored(
  document: Document,
  desired: boolean,
): boolean {
  const current = readWhitespaceIgnored(document.location.href);
  if (current === desired) return true;
  const url = urlWithWhitespaceIgnored(document.location.href, desired);
  document.defaultView?.location.replace(url.href);
  return true;
}
export function readTotalFileCount(document: Document): number | null {
  const selectedTab = document.querySelector<HTMLElement>(
    '[role="tab"][aria-selected="true"]',
  );
  const match = /Files changed\s*\(?\s*(\d+)/i.exec(
    selectedTab?.textContent ?? "",
  );
  if (match?.[1]) return Number(match[1]);
  const counter = /\d+/.exec(
    document.querySelector<HTMLElement>("#files_tab_counter")?.textContent ??
      "",
  );
  return counter?.[0] ? Number(counter[0]) : null;
}
type ViewedControl = HTMLInputElement | HTMLButtonElement;
const LEGACY_ROOTS = [
  "[data-path]",
  ".file[data-file-path]",
  "[data-tagsearch-path]",
];
const ROOTS = [
  '[data-testid="progressive-diffs-list"] [role="region"][id^="diff-"]',
  ...LEGACY_ROOTS,
];
const clean = (value: string) =>
  value.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

function filePath(root: Element): string | null {
  const direct =
    root.getAttribute("data-path") ??
    root.getAttribute("data-file-path") ??
    root.getAttribute("data-tagsearch-path");
  if (direct) return clean(direct);
  const labelled = root.getAttribute("aria-labelledby");
  const heading = labelled ? root.ownerDocument.getElementById(labelled) : null;
  const link =
    heading?.querySelector<HTMLAnchorElement>('a[href^="#diff-"]') ??
    root.querySelector<HTMLAnchorElement>(
      'h1 a[href^="#diff-"],h2 a[href^="#diff-"],h3 a[href^="#diff-"]',
    );
  const value = link?.getAttribute("title") ?? link?.textContent;
  return value ? clean(value) : null;
}
function viewedControl(root: Element): ViewedControl | null {
  const button = root.querySelector<HTMLButtonElement>(
    'button[aria-label="Viewed"],button[aria-label="Not Viewed"]',
  );
  if (button) return button;
  return (
    [...root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      (input) =>
        /viewed/i.test(
          input.labels?.[0]?.textContent ??
            input.getAttribute("aria-label") ??
            "",
        ),
    ) ?? null
  );
}
function isViewed(control: ViewedControl): boolean {
  return control instanceof HTMLInputElement
    ? control.checked
    : control.getAttribute("aria-pressed") === "true" ||
        control.getAttribute("aria-label") === "Viewed";
}
function isGenerated(root: Element): boolean {
  if (
    /some generated files are not rendered by default/i.test(
      root.textContent ?? "",
    )
  )
    return true;
  const semantic = root.querySelector(
    '[data-testid*="generated" i], [aria-label="Generated file" i], [title="Generated file" i]',
  );
  if (semantic) return true;
  return [...root.querySelectorAll(".Label")].some((label) =>
    /^generated(?: file)?$/i.test(label.textContent?.trim() ?? ""),
  );
}
export function discoverFiles(document: Document): GithubDiscovery {
  const roots = [
    ...new Set(
      ROOTS.flatMap((selector) => [...document.querySelectorAll(selector)]),
    ),
  ];
  const files = new Map<string, DiscoveredFile>();
  for (const root of roots) {
    const path = filePath(root);
    const control = viewedControl(root);
    if (path && control)
      files.set(path, {
        path,
        viewed: isViewed(control),
        generated: isGenerated(root),
      });
  }
  const marker = document.querySelector(
    '[data-testid*="virtual"], [aria-label*="Load more" i], button[data-testid*="load-more"]',
  );
  const total = readTotalFileCount(document);
  let completeness: DiscoveryCompleteness = "unknown";
  if (total !== null)
    completeness = files.size >= total ? "complete" : "partial";
  else if (marker) completeness = "partial";
  if (roots.length > 0 && files.size === 0) completeness = "unsupported";
  return { files: [...files.values()], completeness };
}
export function findViewedControl(
  document: Document,
  path: string,
): ViewedControl | null {
  for (const selector of ROOTS)
    for (const root of document.querySelectorAll(selector))
      if (filePath(root) === path) return viewedControl(root);
  return null;
}
export async function setFileViewed(
  document: Document,
  path: string,
  desired: DesiredViewedState,
): Promise<void> {
  const control = findViewedControl(document, path);
  if (!control) throw new Error(`Viewed control disappeared for ${path}`);
  const checked = desired === "viewed";
  if (isViewed(control) === checked) return;
  control.click();
  if (
    !(await waitForCondition(
      control.ownerDocument,
      () =>
        isViewed(control) === checked ||
        (checked &&
          hideViewedFromUrl(document) === true &&
          findViewedControl(document, path) === null),
    ))
  )
    throw new Error(`GitHub did not update ${path}`);
}
function viewedMenuItem(document: Document): HTMLElement | null {
  return (
    [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'),
    ].find((item) => /^Viewed files/i.test(item.textContent?.trim() ?? "")) ??
    null
  );
}

function hideViewedFromUrl(document: Document): boolean | null {
  if (!document.location) return null;
  const value = new URL(document.location.href).searchParams.get(
    "show-viewed-files",
  );
  if (value === "true") return false;
  if (value === "false") return true;
  return null;
}
export function findHideViewedControl(document: Document): HTMLElement | null {
  return viewedMenuItem(document);
}
export async function readHideViewed(
  document: Document,
): Promise<boolean | null> {
  const urlState = hideViewedFromUrl(document);
  if (urlState !== null) return urlState;
  let item = viewedMenuItem(document);
  if (!item) {
    const opener = [
      ...document.querySelectorAll<HTMLButtonElement>("button"),
    ].find(
      (button) =>
        button.getAttribute("aria-label") === "Filter options" ||
        button.textContent?.trim() === "Filter options",
    );
    opener?.click();
    item = await waitForElement(document, () => viewedMenuItem(document));
  }
  return item ? item.getAttribute("aria-checked") !== "true" : null;
}
export async function setHideViewed(
  document: Document,
  desired: boolean,
): Promise<boolean> {
  const urlState = hideViewedFromUrl(document);
  if (urlState !== null) {
    if (urlState === desired) return true;
    const url = new URL(document.location.href);
    url.searchParams.set("show-viewed-files", desired ? "false" : "true");
    document.defaultView?.location.replace(url.href);
    return true;
  }
  const observed = await readHideViewed(document);
  const item = viewedMenuItem(document);
  if (!item) {
    const url = new URL(document.location.href);
    url.searchParams.set("show-viewed-files", desired ? "false" : "true");
    document.defaultView?.location.replace(url.href);
    return true;
  }
  if (observed === null) return false;
  if (observed !== desired) item.click();
  return waitForCondition(
    document,
    () => (item.getAttribute("aria-checked") !== "true") === desired,
  );
}
function waitForCondition(
  document: Document,
  read: () => boolean,
  timeoutMs = 5_000,
): Promise<boolean> {
  if (read()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (value: boolean) => {
      observer.disconnect();
      document.removeEventListener("change", check, true);
      clearTimeout(timeout);
      resolve(value);
    };
    const check = () => {
      if (read()) finish(true);
    };
    const observer = new MutationObserver(check);
    const timeout = setTimeout(() => finish(false), timeoutMs);
    observer.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    document.addEventListener("change", check, true);
  });
}
async function waitForElement(
  document: Document,
  read: () => HTMLElement | null,
): Promise<HTMLElement | null> {
  return (await waitForCondition(document, () => read() !== null))
    ? read()
    : null;
}
