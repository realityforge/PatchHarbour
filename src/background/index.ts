// Coordination is implemented in the Chrome integration slice.
export {};
import { isPullRequestChangesUrl } from "../domain/pull-request-route";

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

async function configure(tabId: number, url?: string): Promise<void> {
  const enabled = url ? isPullRequestChangesUrl(url) : false;
  await chrome.sidePanel.setOptions({ tabId, enabled, path: "panel.html" });
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url || change.status === "complete")
    void configure(tabId, change.url ?? tab.url);
});
chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  if (!message || typeof message !== "object" || sender.tab?.id === undefined)
    return;
  const type = (message as { type?: string }).type;
  if (type === "open-panel")
    void chrome.sidePanel.open({ tabId: sender.tab.id });
  if (type === "route-state")
    void chrome.sidePanel.setOptions({
      tabId: sender.tab.id,
      enabled: (message as { supported?: boolean }).supported === true,
      path: "panel.html",
    });
});
