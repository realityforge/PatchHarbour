import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import type {
  ContentRequest,
  ContentResponse,
  OperationPreview,
  PageSnapshot,
} from "../domain/messages";
import { compilePathPattern } from "../domain/pattern";
import {
  validateSavedPattern,
  type SavedPattern,
} from "../domain/saved-pattern";
import { loadPatterns, PATTERNS_KEY, savePatterns } from "../platform/storage";

import "./styles.css";

async function send(request: ContentRequest): Promise<ContentResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined)
    throw new Error("Open a GitHub Files Changed tab.");
  const response = (await chrome.tabs.sendMessage(
    tab.id,
    request,
  )) as ContentResponse;
  if (response.type === "request-error") throw new Error(response.message);
  return response;
}
const operationId = () => crypto.randomUUID();

function App() {
  const [snapshot, setSnapshot] = useState<PageSnapshot | null>(null);
  const [expression, setExpression] = useState("**/*");
  const [patterns, setPatterns] = useState<readonly SavedPattern[]>([]);
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<{
    id: string;
    completed: number;
    total: number;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const validation = useMemo(
    () => compilePathPattern(expression),
    [expression],
  );

  const refresh = async (silent = false) => {
    try {
      const response = await send({ type: "snapshot-request" });
      if (response.type === "page-snapshot") {
        setSnapshot(response);
      }
    } catch {
      setSnapshot(null);
      if (!silent)
        setMessage("Open a GitHub pull request’s Files Changed page.");
    }
  };
  const waitForSnapshot = async (
    accepts: (value: PageSnapshot) => boolean,
    attempts = 150,
  ): Promise<PageSnapshot> => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        const response = await send({ type: "snapshot-request" });
        if (response.type !== "page-snapshot") continue;
        setSnapshot(response);
        if (accepts(response)) return response;
      } catch {
        // Content script is reconnecting after GitHub navigation.
      }
    }
    throw new Error("GitHub did not finish preparing the changed files.");
  };
  useEffect(() => {
    let panelPort: chrome.runtime.Port | undefined;
    let disposed = false;
    const connectTab = (tabId: number) => {
      const previous = panelPort;
      panelPort = undefined;
      previous?.disconnect();
      if (disposed) return;
      const port = chrome.tabs.connect(tabId, { name: "patchharbour-panel" });
      panelPort = port;
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (panelPort !== port) return;
        panelPort = undefined;
      });
    };
    const connectActiveTab = async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!disposed && tab?.id !== undefined) connectTab(tab.id);
    };
    const activated = ({ tabId }: chrome.tabs.TabActiveInfo) =>
      connectTab(tabId);
    chrome.tabs.onActivated.addListener(activated);
    void connectActiveTab();
    void refresh();
    const reconnectTimer = window.setInterval(() => {
      void refresh(true);
      if (!panelPort) void connectActiveTab();
    }, 1_500);
    void loadPatterns()
      .then((value) => setPatterns(value.patterns))
      .catch((error: unknown) =>
        setMessage(error instanceof Error ? error.message : String(error)),
      );
    const listener = (
      changes: Record<string, chrome.storage.StorageChange>,
    ) => {
      if (changes[PATTERNS_KEY])
        void loadPatterns()
          .then((value) => setPatterns(value.patterns))
          .catch((error: unknown) =>
            setMessage(error instanceof Error ? error.message : String(error)),
          );
    };
    chrome.storage.onChanged.addListener(listener);
    const runtime = (value: ContentResponse) => {
      if (value.type === "operation-progress" && !value.done)
        setProgress({
          id: value.operationId,
          completed: value.completed,
          total: value.total,
        });
    };
    chrome.runtime.onMessage.addListener(runtime);
    return () => {
      disposed = true;
      chrome.tabs.onActivated.removeListener(activated);
      panelPort?.disconnect();
      chrome.storage.onChanged.removeListener(listener);
      chrome.runtime.onMessage.removeListener(runtime);
      clearInterval(reconnectTimer);
    };
  }, []);

  async function run(
    desiredState: "viewed" | "unviewed",
    generatedOnly = false,
    selected = expression,
    source = `match:${desiredState}`,
  ) {
    setBusy(source);
    try {
      if (!snapshot) return;
      if (desiredState === "unviewed" && snapshot.filter.observed === true) {
        setMessage("Temporarily showing viewed files for this action…");
        try {
          try {
            await send({
              type: "operational-filter-request",
              desired: false,
            });
          } catch {
            // Navigation can close the message channel; polling is authoritative.
          }
          const ready = await waitForSnapshot(
            (value) =>
              value.filter.observed === false &&
              !value.discovering &&
              value.completeness === "complete",
          );
          await runOperation(ready, desiredState, generatedOnly, selected);
        } finally {
          try {
            await send({
              type: "operational-filter-request",
              desired: null,
            });
          } catch {
            // Navigation can close the message channel; polling is authoritative.
          }
          await waitForSnapshot(
            (value) => value.filter.observed === value.filter.desired,
            50,
          );
        }
      } else {
        await runOperation(snapshot, desiredState, generatedOnly, selected);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }
  async function runOperation(
    currentSnapshot: PageSnapshot,
    desiredState: "viewed" | "unviewed",
    generatedOnly: boolean,
    selected: string,
  ) {
    const id = operationId();
    const preview = (await send({
      type: "preview-request",
      operationId: id,
      routeKey: currentSnapshot.routeKey,
      revision: currentSnapshot.revision,
      desiredState,
      ...(generatedOnly ? { generatedOnly: true } : { expression: selected }),
    })) as OperationPreview;
    if (preview.type !== "operation-preview" || preview.error) {
      setMessage(preview.error ?? "Unable to preview operation.");
      return;
    }
    if (preview.changeCount === 0) {
      setMessage(
        preview.skippedCount === 0
          ? "No discovered files matched."
          : `Nothing to change (${String(preview.skippedCount)} already correct).`,
      );
      return;
    }
    if (
      preview.requiresConfirmation &&
      !confirm(`Change ${preview.changeCount} discovered files?`)
    )
      return;
    setProgress({ id, completed: 0, total: preview.changeCount });
    setCancelling(false);
    try {
      const result = await send({
        type: "execute-request",
        operationId: id,
        routeKey: currentSnapshot.routeKey,
        revision: currentSnapshot.revision,
      });
      if (result.type !== "operation-progress")
        throw new Error("GitHub returned an unexpected operation response.");
      setMessage(
        result.cancelled
          ? `Cancelled after ${result.completed} files.`
          : `Changed ${String(result.completed - (result.failures?.length ?? 0))} files${result.failures?.length ? `; ${String(result.failures.length)} failed` : ""}.`,
      );
    } finally {
      setCancelling(false);
      setProgress(null);
      await refresh(true);
    }
  }
  async function save() {
    const candidate = {
      id: editingId ?? crypto.randomUUID(),
      name,
      expression,
    };
    const valid = validateSavedPattern(candidate, patterns);
    if (!valid.ok) {
      setMessage(valid.error);
      return;
    }
    try {
      const confirmed = await loadPatterns();
      await savePatterns({
        version: 1,
        patterns: editingId
          ? confirmed.patterns.map((pattern) =>
              pattern.id === editingId ? valid.pattern : pattern,
            )
          : [...confirmed.patterns, valid.pattern],
      });
      setName("");
      setEditingId(null);
      setMessage(editingId ? "Pattern updated." : "Pattern saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }
  async function remove(id: string) {
    const pattern = patterns.find((candidate) => candidate.id === id);
    if (!pattern || !confirm(`Remove saved pattern “${pattern.name}”?`)) return;
    setRemovingId(id);
    try {
      const current = await loadPatterns();
      await savePatterns({
        version: 1,
        patterns: current.patterns.filter((pattern) => pattern.id !== id),
      });
      if (editingId === id) {
        setEditingId(null);
        setName("");
      }
      setMessage(`Removed saved pattern “${pattern.name}”.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setRemovingId(null);
    }
  }
  async function filter(desired: boolean) {
    setBusy(`filter:${String(desired)}`);
    try {
      try {
        const response = await send({ type: "filter-request", desired });
        if (response.type === "filter-result" && !response.ok)
          throw new Error(response.error ?? "Filter unavailable.");
      } catch {
        // Navigation can close the message channel; reconnect below is authoritative.
      }
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        try {
          const response = await send({ type: "snapshot-request" });
          if (
            response.type === "page-snapshot" &&
            response.filter.observed === desired
          ) {
            setSnapshot(response);
            setMessage(`Hide viewed files ${desired ? "on" : "off"}.`);
            return;
          }
        } catch {
          // Content script is reconnecting after GitHub navigation.
        }
      }
      setMessage("GitHub did not finish applying the filter.");
    } finally {
      setBusy(null);
    }
  }
  async function whitespace(desired: boolean) {
    setBusy(`whitespace:${String(desired)}`);
    try {
      try {
        const response = await send({
          type: "whitespace-request",
          desired,
        });
        if (response.type === "whitespace-result" && !response.ok)
          throw new Error(response.error ?? "Whitespace setting unavailable.");
      } catch {
        // Navigation can close the message channel; reconnect below is authoritative.
      }
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        try {
          const response = await send({ type: "snapshot-request" });
          if (
            response.type === "page-snapshot" &&
            response.whitespaceIgnored === desired
          ) {
            setSnapshot(response);
            setMessage(
              desired ? "Whitespace ignored." : "Whitespace displayed.",
            );
            return;
          }
        } catch {
          // Content script is reconnecting after GitHub navigation.
        }
      }
      setMessage("GitHub did not finish updating the whitespace view.");
    } finally {
      setBusy(null);
    }
  }

  const actionsUnavailable =
    !snapshot ||
    snapshot.discovering ||
    (snapshot.completeness !== "complete" && snapshot.filter.observed !== true);
  const discoveredCount = snapshot?.files.length ?? 0;
  const totalCount = snapshot?.totalCount;
  const discoveryRatio = totalCount
    ? Math.min(1, discoveredCount / totalCount)
    : 0;
  return (
    <main>
      <header>
        <img src="/icons/icon-48.png" alt="" />
        <div>
          <h1>PatchHarbour</h1>
          <p>Bring changed files safely into port.</p>
        </div>
      </header>
      <div class="status-row" role="status">
        {snapshot && (
          <div class="discovery-status">
            <span>
              {discoveredCount}/{totalCount ?? "?"} files discovered
            </span>
            <span
              class={`discovery-pie ${discoveryRatio >= 1 ? "complete" : ""}`}
              aria-label={`${String(Math.round(discoveryRatio * 100))}% discovered`}
              style={{
                "--discovery-angle": `${String(discoveryRatio * 360)}deg`,
              }}
            />
          </div>
        )}
      </div>
      <div class="operation-status" role="status" aria-live="polite">
        {message}
      </div>
      {snapshot &&
        !snapshot.discovering &&
        snapshot.completeness === "partial" && (
          <p class={snapshot.filter.observed ? "muted" : "error"} role="alert">
            {snapshot.filter.observed
              ? "Viewed files are hidden. PatchHarbour will temporarily show them when an action needs the full file list."
              : "Discovery stopped before GitHub exposed every changed file. Bulk actions remain unavailable."}
          </p>
        )}
      <section>
        <div class="section-title">
          <h2>Viewed filter</h2>
          <span>Global preference</span>
        </div>
        <div class="segmented">
          <button
            class={snapshot?.filter.desired ? "active" : ""}
            disabled={!snapshot || busy !== null}
            onClick={() => void filter(true)}
          >
            {busy === "filter:true" ? "Applying…" : "Hide viewed"}
          </button>
          <button
            class={!snapshot?.filter.desired ? "active" : ""}
            disabled={!snapshot || busy !== null}
            onClick={() => void filter(false)}
          >
            {busy === "filter:false" ? "Applying…" : "Show viewed"}
          </button>
        </div>
        {snapshot?.filter.status === "failed" && (
          <p class="error">GitHub did not apply the saved filter preference.</p>
        )}
        {snapshot?.filter.status === "unsupported" && snapshot && (
          <p class="muted">
            GitHub’s filter menu was not available during startup. Choose a
            setting to retry.
          </p>
        )}
      </section>
      <section>
        <div class="section-title">
          <h2>Whitespace</h2>
          <span>Diff display</span>
        </div>
        <div class="segmented">
          <button
            class={!snapshot?.whitespaceIgnored ? "active" : ""}
            disabled={!snapshot || busy !== null}
            onClick={() => void whitespace(false)}
          >
            {busy === "whitespace:false" ? "Applying…" : "Show whitespace"}
          </button>
          <button
            class={snapshot?.whitespaceIgnored ? "active" : ""}
            disabled={!snapshot || busy !== null}
            onClick={() => void whitespace(true)}
          >
            {busy === "whitespace:true" ? "Applying…" : "Ignore whitespace"}
          </button>
        </div>
      </section>
      <section>
        <div class="section-title">
          <h2>Generated files</h2>
          <span>
            {snapshot?.files.filter((file) => file.generated).length ?? 0}{" "}
            discovered
          </span>
        </div>
        <p class="muted">
          Apply to generated files currently identified by GitHub.
        </p>
        <div class="actions">
          <button
            class="primary"
            disabled={actionsUnavailable || busy !== null}
            onClick={() =>
              void run("viewed", true, expression, "generated:viewed")
            }
          >
            {busy === "generated:viewed" ? "Marking…" : "Mark viewed"}
          </button>
          <button
            disabled={actionsUnavailable || busy !== null}
            onClick={() =>
              void run("unviewed", true, expression, "generated:unviewed")
            }
          >
            {busy === "generated:unviewed" ? "Marking…" : "Mark unviewed"}
          </button>
        </div>
      </section>
      <section>
        <div class="section-title">
          <h2>Match files</h2>
        </div>
        <label>
          Glob or /regex/
          <input
            value={expression}
            onInput={(event) => setExpression(event.currentTarget.value)}
            aria-invalid={!validation.ok}
          />
        </label>
        {!validation.ok && <p class="error">{validation.error}</p>}
        <div class="actions">
          <button
            class="primary"
            disabled={actionsUnavailable || !validation.ok || busy !== null}
            onClick={() => void run("viewed")}
          >
            {busy === "match:viewed" ? "Marking…" : "Mark viewed"}
          </button>
          <button
            disabled={actionsUnavailable || !validation.ok || busy !== null}
            onClick={() => void run("unviewed")}
          >
            {busy === "match:unviewed" ? "Marking…" : "Mark unviewed"}
          </button>
        </div>
      </section>
      <section>
        <div class="section-title">
          <h2>Saved patterns</h2>
          <span>{patterns.length}</span>
        </div>
        {patterns.length === 0 && (
          <p class="empty">Save a pattern for repeat reviews.</p>
        )}
        {patterns.map((pattern) => (
          <div class="saved" key={pattern.id}>
            <button
              class="saved-name"
              onClick={() => {
                setExpression(pattern.expression);
                setName(pattern.name);
                setEditingId(pattern.id);
              }}
            >
              <strong>{pattern.name}</strong>
              <code>{pattern.expression}</code>
            </button>
            <button
              title="Mark viewed"
              aria-label={`Mark files matching ${pattern.name} as viewed`}
              disabled={actionsUnavailable || busy !== null}
              onClick={() =>
                void run(
                  "viewed",
                  false,
                  pattern.expression,
                  `saved:${pattern.id}:viewed`,
                )
              }
            >
              {busy === `saved:${pattern.id}:viewed` ? "…" : "✓"}
            </button>
            <button
              title="Mark unviewed"
              aria-label={`Mark files matching ${pattern.name} as unviewed`}
              disabled={actionsUnavailable || busy !== null}
              onClick={() =>
                void run(
                  "unviewed",
                  false,
                  pattern.expression,
                  `saved:${pattern.id}:unviewed`,
                )
              }
            >
              {busy === `saved:${pattern.id}:unviewed` ? "…" : "○"}
            </button>
            <button
              class="danger"
              title="Remove"
              aria-label={`Remove saved pattern ${pattern.name}`}
              disabled={removingId !== null}
              onClick={() => void remove(pattern.id)}
            >
              {removingId === pattern.id ? "…" : "×"}
            </button>
          </div>
        ))}
        <div class="save-row">
          <input
            placeholder="Pattern name"
            value={name}
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <button
            disabled={!name.trim() || !validation.ok}
            onClick={() => void save()}
          >
            {editingId ? "Update" : "Save current"}
          </button>
        </div>
      </section>
      {progress && (
        <div class="progress">
          <div>
            <strong>Working…</strong>
            <span>
              {progress.completed} / {progress.total}
            </span>
          </div>
          <progress value={progress.completed} max={progress.total} />
          <button
            disabled={cancelling}
            onClick={() => {
              setCancelling(true);
              void send({
                type: "cancel-request",
                operationId: progress.id,
              }).catch((error: unknown) => {
                setCancelling(false);
                setMessage(
                  error instanceof Error ? error.message : String(error),
                );
              });
            }}
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
        </div>
      )}
      <footer>Changes use GitHub’s native Viewed controls.</footer>
    </main>
  );
}
const root = document.getElementById("app");
if (!root) throw new Error("Panel root is missing.");
render(<App />, root);
