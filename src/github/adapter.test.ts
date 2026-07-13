import { describe, expect, it, vi } from "vitest";
import {
  discoverFiles,
  findViewedControl,
  readHideViewed,
  readTotalFileCount,
  readWhitespaceIgnored,
  setFileViewed,
  setHideViewed,
  setWhitespaceIgnored,
  urlWithWhitespaceIgnored,
} from "./adapter";

function page(): Document {
  return new DOMParser().parseFromString(
    `<span id="files_tab_counter">2</span><div data-path="src/a.ts"><label><input type="checkbox">Viewed</label></div><div data-path="dist/a.js"><span data-testid="generated-file">Generated file</span><label><input type="checkbox" checked>Viewed</label></div>`,
    "text/html",
  );
}
describe("GitHub adapter", () => {
  it("discovers viewed and generated files", () =>
    expect(discoverFiles(page())).toMatchObject({
      completeness: "complete",
      files: [
        { path: "src/a.ts", viewed: false },
        { path: "dist/a.js", viewed: true, generated: true },
      ],
    }));
  it("sets desired state through a real click", async () => {
    const doc = page();
    await setFileViewed(doc, "src/a.ts", "viewed");
    expect(discoverFiles(doc).files[0]?.viewed).toBe(true);
  });
  it("reports partial counts", () => {
    const doc = page();
    doc.querySelector("[data-path]")?.remove();
    expect(discoverFiles(doc).completeness).toBe("partial");
  });
  it("reads totals from the selected tab and reports unknown or unsupported markup", () => {
    const tab = new DOMParser().parseFromString(
      `<div role="tab" aria-selected="true">Files changed (12)</div>`,
      "text/html",
    );
    expect(readTotalFileCount(tab)).toBe(12);
    expect(discoverFiles(tab).completeness).toBe("partial");
    expect(discoverFiles(new Document()).completeness).toBe("unknown");
    const loading = new DOMParser().parseFromString(
      `<button aria-label="Load more files">Load more</button>`,
      "text/html",
    );
    expect(discoverFiles(loading).completeness).toBe("partial");
    const unsupported = new DOMParser().parseFromString(
      `<span id="files_tab_counter">1</span><div data-path="src/a.ts"></div>`,
      "text/html",
    );
    expect(discoverFiles(unsupported).completeness).toBe("unsupported");
  });
  it("returns missing controls and avoids clicking an already-correct file", async () => {
    const doc = page();
    expect(findViewedControl(doc, "missing.ts")).toBeNull();
    await expect(
      setFileViewed(doc, "dist/a.js", "viewed"),
    ).resolves.toBeUndefined();
    await expect(setFileViewed(doc, "missing.ts", "viewed")).rejects.toThrow(
      "Viewed control disappeared",
    );
  });
  it("supports GitHub's progressive button UI without generated false positives", async () => {
    const doc = new DOMParser().parseFromString(
      `<div data-testid="progressive-diffs-list"><div role="region" id="diff-1" aria-labelledby="file-1"><h3 id="file-1"><a href="#diff-1">\u200esrc/generated-name.ts\u200e</a></h3><p>const generated = true</p><button aria-label="Not Viewed">Viewed</button></div></div>`,
      "text/html",
    );
    expect(discoverFiles(doc).files).toEqual([
      { path: "src/generated-name.ts", viewed: false, generated: false },
    ]);
    const button = doc.querySelector("button");
    if (!button) throw new Error("button fixture missing");
    button.addEventListener("click", () =>
      button.setAttribute("aria-label", "Viewed"),
    );
    await setFileViewed(doc, "src/generated-name.ts", "viewed");
    expect(discoverFiles(doc).files[0]?.viewed).toBe(true);
  });
  it("reports a progressive diff complete when every file is present", () => {
    const doc = new DOMParser().parseFromString(
      `<span id="files_tab_counter">1</span><div data-testid="progressive-diffs-list"><div role="region" id="diff-1" aria-labelledby="file-1"><h3 id="file-1"><a href="#diff-1">src/a.ts</a></h3><button aria-label="Not Viewed">Viewed</button></div></div>`,
      "text/html",
    );
    expect(discoverFiles(doc).completeness).toBe("complete");
  });
  it("waits for GitHub to update a Viewed control", async () => {
    const doc = new DOMParser().parseFromString(
      `<div data-path="src/delayed.ts"><button aria-label="Not Viewed">Viewed</button></div>`,
      "text/html",
    );
    const button = doc.querySelector("button");
    if (!button) throw new Error("button fixture missing");
    button.addEventListener("click", () => {
      setTimeout(() => button.setAttribute("aria-label", "Viewed"), 20);
    });
    await setFileViewed(doc, "src/delayed.ts", "viewed");
    expect(discoverFiles(doc).files[0]?.viewed).toBe(true);
  });
  it("accepts GitHub hiding a file after it is marked viewed", async () => {
    history.replaceState({}, "", "/pull/1/changes?show-viewed-files=false");
    document.body.innerHTML =
      '<div data-path="src/hidden.ts"><button aria-label="Not Viewed">Viewed</button></div>';
    const root = document.querySelector("[data-path]");
    const button = document.querySelector("button");
    if (!root || !button) throw new Error("hidden file fixture missing");
    button.addEventListener("click", () => root.remove());

    await expect(
      setFileViewed(document, "src/hidden.ts", "viewed"),
    ).resolves.toBeUndefined();
  });
  it("recognizes GitHub's generated-file rendering notice", () => {
    const doc = new DOMParser().parseFromString(
      `<div data-testid="progressive-diffs-list"><div role="region" id="diff-generated" aria-labelledby="generated-heading"><h3 id="generated-heading"><a href="#diff-generated">database/schema.sql</a></h3><p>Some generated files are not rendered by default. Learn more about customizing how changed files appear on GitHub.</p><button aria-label="Not Viewed">Viewed</button></div></div>`,
      "text/html",
    );
    expect(discoverFiles(doc).files).toEqual([
      { path: "database/schema.sql", viewed: false, generated: true },
    ]);
  });
  it("recognizes GitHub's generated label", () => {
    const doc = new DOMParser().parseFromString(
      `<span id="files_tab_counter">1</span><div data-path="dist/output.js"><span class="Label">Generated</span><label><input type="checkbox">Viewed</label></div>`,
      "text/html",
    );
    expect(discoverFiles(doc).files[0]?.generated).toBe(true);
  });
  it("reads alternate legacy paths and accessible checkbox labels", () => {
    const doc = new DOMParser().parseFromString(
      `<span id="files_tab_counter">2</span>
       <div class="file" data-file-path="\u200esrc/legacy.ts\u200e"><input type="checkbox" aria-label="Viewed" checked></div>
       <div data-tagsearch-path="src/tagged.ts"><label for="tagged">Viewed file</label><input id="tagged" type="checkbox"></div>`,
      "text/html",
    );
    expect(discoverFiles(doc).files).toEqual([
      { path: "src/legacy.ts", viewed: true, generated: false },
      { path: "src/tagged.ts", viewed: false, generated: false },
    ]);
  });
  it("reads progressive headings from titles and semantic generated markers", () => {
    const doc = new DOMParser().parseFromString(
      `<span id="files_tab_counter">2</span><div data-testid="progressive-diffs-list">
       <div role="region" id="diff-one" aria-labelledby="heading-one"><h3 id="heading-one"><a href="#diff-one" title="src/titled.ts">abbreviated</a></h3><span title="Generated file"></span><button aria-label="Viewed" aria-pressed="false"></button></div>
       <div role="region" id="diff-two"><h2><a href="#diff-two">src/pressed.ts</a></h2><button aria-label="Not Viewed" aria-pressed="true"></button></div>
       </div>`,
      "text/html",
    );
    expect(discoverFiles(doc).files).toEqual([
      { path: "src/titled.ts", viewed: true, generated: true },
      { path: "src/pressed.ts", viewed: true, generated: false },
    ]);
  });
  it("drives GitHub's Viewed files menu item as a hide preference", async () => {
    const doc = new DOMParser().parseFromString(
      `<button aria-label="Filter options"></button><div role="menuitemcheckbox" aria-checked="true">Viewed files</div>`,
      "text/html",
    );
    const item = doc.querySelector<HTMLElement>('[role="menuitemcheckbox"]');
    if (!item) throw new Error("menu fixture missing");
    item.addEventListener("click", () =>
      item.setAttribute(
        "aria-checked",
        item.getAttribute("aria-checked") === "true" ? "false" : "true",
      ),
    );
    await expect(setHideViewed(doc, true)).resolves.toBe(true);
    expect(item.getAttribute("aria-checked")).toBe("false");
  });
  it("waits for GitHub to render the Viewed files menu", async () => {
    const doc = new DOMParser().parseFromString(
      `<button aria-label="Filter options"></button>`,
      "text/html",
    );
    const opener = doc.querySelector("button");
    if (!opener) throw new Error("opener fixture missing");
    opener.addEventListener("click", () => {
      setTimeout(() => {
        const item = doc.createElement("div");
        item.setAttribute("role", "menuitemcheckbox");
        item.setAttribute("aria-checked", "true");
        item.textContent = "Viewed files";
        doc.body.append(item);
      }, 20);
    });
    await expect(readHideViewed(doc)).resolves.toBe(false);
  });
  it("reads GitHub's stable show-viewed-files URL state without an open menu", async () => {
    history.replaceState({}, "", "/pull/1/changes?show-viewed-files=false");
    await expect(readHideViewed(document)).resolves.toBe(true);
    await expect(setHideViewed(document, true)).resolves.toBe(true);
  });
  it("reads both stable show-viewed-files URL states", async () => {
    history.replaceState({}, "", "/pull/1/changes?show-viewed-files=true");
    await expect(readHideViewed(document)).resolves.toBe(false);
    history.replaceState({}, "", "/pull/1/changes?show-viewed-files=false");
    await expect(readHideViewed(document)).resolves.toBe(true);
  });
  it("does not click a Viewed menu already matching the preference", async () => {
    const doc = new DOMParser().parseFromString(
      `<div role="menuitemcheckbox" aria-checked="false">Viewed files</div>`,
      "text/html",
    );
    const item = doc.querySelector<HTMLElement>('[role="menuitemcheckbox"]');
    if (!item) throw new Error("menu fixture missing");
    const clicked = vi.fn();
    item.addEventListener("click", clicked);
    await expect(setHideViewed(doc, true)).resolves.toBe(true);
    expect(clicked).not.toHaveBeenCalled();
  });
  it("opens a text-labelled Filter options button", async () => {
    const doc = new DOMParser().parseFromString(
      `<button>Filter options</button>`,
      "text/html",
    );
    doc.querySelector("button")?.addEventListener("click", () => {
      const item = doc.createElement("div");
      item.setAttribute("role", "menuitemcheckbox");
      item.setAttribute("aria-checked", "false");
      item.textContent = "Viewed files";
      doc.body.append(item);
    });
    await expect(readHideViewed(doc)).resolves.toBe(true);
  });
  it("returns null when no Viewed filter can be rendered", async () => {
    vi.useFakeTimers();
    const doc = new DOMParser().parseFromString("<main></main>", "text/html");
    const result = readHideViewed(doc);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBeNull();
    vi.useRealTimers();
  });
  it("reads and updates GitHub's whitespace URL state", () => {
    const source =
      "https://github.com/realityforge/braid/pull/8/changes?show-viewed-files=false&diff=split#diff-example";
    expect(readWhitespaceIgnored(source)).toBe(false);
    const ignored = urlWithWhitespaceIgnored(source, true);
    expect(ignored.searchParams.get("w")).toBe("1");
    expect(ignored.searchParams.get("show-viewed-files")).toBe("false");
    expect(ignored.searchParams.get("diff")).toBe("split");
    expect(ignored.hash).toBe("#diff-example");
    expect(readWhitespaceIgnored(ignored)).toBe(true);
    const shown = urlWithWhitespaceIgnored(ignored, false);
    expect(shown.searchParams.has("w")).toBe(false);
    expect(shown.searchParams.get("diff")).toBe("split");
    expect(shown.hash).toBe("#diff-example");
    history.replaceState({}, "", "/pull/8/changes?w=1");
    expect(setWhitespaceIgnored(document, true)).toBe(true);
  });
});
