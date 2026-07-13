import { beforeEach, describe, expect, it, vi } from "vitest";

type UpdatedListener = (
  tabId: number,
  change: { status?: string; url?: string },
  tab: { url?: string },
) => void;
type MessageListener = (
  message: unknown,
  sender: { tab?: { id?: number } },
  respond: (response: unknown) => void,
) => void;

describe("background side-panel coordination", () => {
  let updated: UpdatedListener;
  let messaged: MessageListener;
  let removed: (tabId: number) => void;
  const setPanelBehavior = vi.fn(() => Promise.resolve());
  const setOptions = vi.fn(() => Promise.resolve());
  const open = vi.fn(() => Promise.resolve());

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    Object.assign(globalThis, {
      chrome: {
        sidePanel: { open, setOptions, setPanelBehavior },
        tabs: {
          onUpdated: {
            addListener: (listener: UpdatedListener) => {
              updated = listener;
            },
          },
          onRemoved: {
            addListener: (listener: (tabId: number) => void) => {
              removed = listener;
            },
          },
        },
        runtime: {
          onMessage: {
            addListener: (listener: MessageListener) => {
              messaged = listener;
            },
          },
        },
      },
    });
    await import("./index");
  });

  it("enables the panel only for Files Changed routes", async () => {
    expect(setPanelBehavior).toHaveBeenCalledWith({
      openPanelOnActionClick: true,
    });

    updated(7, { url: "https://github.com/acme/widget/pull/3/changes" }, {});
    updated(7, { status: "complete" }, { url: "https://github.com/acme" });
    await vi.waitFor(() => expect(setOptions).toHaveBeenCalledTimes(2));
    expect(setOptions).toHaveBeenNthCalledWith(1, {
      tabId: 7,
      enabled: true,
      path: "panel.html",
    });
    expect(setOptions).toHaveBeenNthCalledWith(2, {
      tabId: 7,
      enabled: false,
      path: "panel.html",
    });
  });

  it("opens and reconfigures the native panel for content messages", () => {
    const respond = vi.fn();
    messaged({ type: "open-panel" }, { tab: { id: 9 } }, respond);
    expect(open).toHaveBeenCalledWith({ tabId: 9 });

    messaged(
      { type: "route-state", supported: false },
      { tab: { id: 9 } },
      respond,
    );
    expect(setOptions).toHaveBeenCalledWith({
      tabId: 9,
      enabled: false,
      path: "panel.html",
    });

    messaged({ type: "open-panel" }, {}, respond);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("keeps temporary filter overrides scoped to a tab and route", () => {
    const respond = vi.fn();
    messaged(
      {
        type: "set-filter-override",
        routeKey: "acme/widget/pull/3/changes",
        desired: false,
      },
      { tab: { id: 9 } },
      respond,
    );
    expect(respond).toHaveBeenLastCalledWith({
      type: "filter-override-result",
      desired: false,
    });

    messaged(
      {
        type: "get-filter-override",
        routeKey: "acme/widget/pull/3/changes",
      },
      { tab: { id: 9 } },
      respond,
    );
    expect(respond).toHaveBeenLastCalledWith({
      type: "filter-override-result",
      desired: false,
    });

    removed(9);
    messaged(
      {
        type: "get-filter-override",
        routeKey: "acme/widget/pull/3/changes",
      },
      { tab: { id: 9 } },
      respond,
    );
    expect(respond).toHaveBeenLastCalledWith({
      type: "filter-override-result",
      desired: null,
    });
  });
});
