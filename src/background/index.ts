// Coordination is implemented in the Chrome integration slice.
export {};
import { isPullRequestChangesUrl } from "../domain/pull-request-route";

interface FilterOverride {
  readonly routeKey: string;
  readonly desired: boolean;
}

const filterOverrides = new Map<number, FilterOverride>();

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

async function configure(tabId: number, url?: string): Promise<void> {
  const enabled = url ? isPullRequestChangesUrl(url) : false;
  await chrome.sidePanel.setOptions({ tabId, enabled, path: "panel.html" });
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url || change.status === "complete")
    void configure(tabId, change.url ?? tab.url);
});
chrome.tabs.onRemoved.addListener((tabId) => filterOverrides.delete(tabId));
chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (!message || typeof message !== "object" || sender.tab?.id === undefined)
    return;
  const tabId = sender.tab.id;
  const type = (message as { type?: string }).type;
  if (type === "open-panel") void chrome.sidePanel.open({ tabId });
  if (type === "route-state")
    void chrome.sidePanel.setOptions({
      tabId,
      enabled: (message as { supported?: boolean }).supported === true,
      path: "panel.html",
    });
  if (type === "set-filter-override") {
    const request = message as {
      routeKey?: string;
      desired?: boolean | null;
    };
    if (request.desired === null) filterOverrides.delete(tabId);
    else if (request.routeKey && typeof request.desired === "boolean")
      filterOverrides.set(tabId, {
        routeKey: request.routeKey,
        desired: request.desired,
      });
    respond({ type: "filter-override-result", desired: request.desired });
  }
  if (type === "get-filter-override") {
    const routeKey = (message as { routeKey?: string }).routeKey;
    const current = filterOverrides.get(tabId);
    if (current && current.routeKey !== routeKey) filterOverrides.delete(tabId);
    respond({
      type: "filter-override-result",
      desired:
        current && current.routeKey === routeKey ? current.desired : null,
    });
  }
});
