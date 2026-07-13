export type HarnessRequest = Record<string, unknown> & { type: string };
export type HarnessResponse = Record<string, unknown> & { type: string };

export interface PanelConnection {
  tabId: number;
  disconnected: boolean;
}

export interface ContentHarnessControls {
  __phSend: (request: HarnessRequest) => Promise<HarnessResponse>;
  __phOutbound: HarnessResponse[];
  __phConnect: () => () => void;
}

export interface PanelHarnessControls {
  __phPanelConnections: PanelConnection[];
  __phActivateTab: (tabId: number) => void;
  __phDisconnectLastPanel: () => void;
  __phRuntimeLastErrorReads: () => number;
  __phSetDiscoveryInProgress: () => void;
  __phSetDiscoveryComplete: () => void;
}

export function installContentChromeHarness(): void {
  type Listener = (
    request: HarnessRequest,
    sender: object,
    respond: (response: HarnessResponse) => void,
  ) => boolean;
  const listeners: Listener[] = [];
  const connectListeners: ((port: {
    name: string;
    onDisconnect: { addListener: (listener: () => void) => void };
  }) => void)[] = [];
  const outbound: HarnessResponse[] = [];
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
        sendMessage: (message: HarnessResponse) => {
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
    __phSend: (request: HarnessRequest) =>
      new Promise<HarnessResponse>((resolveResponse, reject) => {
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
}

export function installPanelChromeHarness(): void {
  let savedPatterns = {
    version: 1,
    patterns: [{ id: "docs", name: "Documentation", expression: "docs/**" }],
  };
  const storageListeners: ((
    changes: Record<string, chrome.storage.StorageChange>,
  ) => void)[] = [];
  const panelConnections: PanelConnection[] = [];
  const panelDisconnectListeners: (() => void)[][] = [];
  let runtimeLastErrorReads = 0;
  let activatedListener: ((info: { tabId: number }) => void) | undefined;
  let activeTabId = 1;
  let snapshot = {
    type: "page-snapshot",
    routeKey: "realityforge/braid/pull/8/changes",
    revision: 1,
    completeness: "complete",
    files: [
      { path: "src/example.ts", viewed: false, generated: false },
      { path: "dist/example.js", viewed: false, generated: true },
    ],
    totalCount: 2,
    discovering: false,
    whitespaceIgnored: false,
    filter: { desired: false, observed: false, status: "ready" },
  };
  const runtime = {
    onMessage: {
      addListener: () => undefined,
      removeListener: () => undefined,
    },
  };
  Object.defineProperty(runtime, "lastError", {
    get: () => {
      runtimeLastErrorReads += 1;
      return undefined;
    },
  });
  Object.assign(globalThis, {
    chrome: {
      tabs: {
        query: () => Promise.resolve([{ id: activeTabId }]),
        connect: (tabId: number) => {
          const connection = { tabId, disconnected: false };
          const disconnectListeners: (() => void)[] = [];
          panelConnections.push(connection);
          panelDisconnectListeners.push(disconnectListeners);
          return {
            disconnect: () => {
              connection.disconnected = true;
            },
            onDisconnect: {
              addListener: (listener: () => void) =>
                disconnectListeners.push(listener),
            },
          };
        },
        onActivated: {
          addListener: (listener: (info: { tabId: number }) => void) => {
            activatedListener = listener;
          },
          removeListener: () => {
            activatedListener = undefined;
          },
        },
        sendMessage: (
          _id: number,
          request: { type: string; desired?: boolean },
        ) => {
          if (request.type === "snapshot-request")
            return Promise.resolve(snapshot);
          if (request.type === "whitespace-request") {
            snapshot = {
              ...snapshot,
              whitespaceIgnored: request.desired === true,
            };
            return Promise.resolve({ type: "whitespace-result", ok: true });
          }
          return Promise.resolve({ type: "filter-result", ok: true });
        },
      },
      storage: {
        sync: {
          get: () => Promise.resolve({ savedPatterns }),
          set: (value: { savedPatterns: typeof savedPatterns }) => {
            savedPatterns = value.savedPatterns;
            for (const listener of storageListeners)
              listener({ savedPatterns: { newValue: savedPatterns } });
            return Promise.resolve();
          },
        },
        onChanged: {
          addListener: (
            listener: (
              changes: Record<string, chrome.storage.StorageChange>,
            ) => void,
          ) => storageListeners.push(listener),
          removeListener: (
            listener: (
              changes: Record<string, chrome.storage.StorageChange>,
            ) => void,
          ) => {
            const index = storageListeners.indexOf(listener);
            if (index >= 0) storageListeners.splice(index, 1);
          },
        },
      },
      runtime,
    },
    __phPanelConnections: panelConnections,
    __phActivateTab: (tabId: number) => {
      activeTabId = tabId;
      activatedListener?.({ tabId });
    },
    __phDisconnectLastPanel: () => {
      for (const listener of panelDisconnectListeners.at(-1) ?? []) listener();
    },
    __phRuntimeLastErrorReads: () => runtimeLastErrorReads,
    __phSetDiscoveryInProgress: () => {
      snapshot = {
        ...snapshot,
        files: Array.from({ length: 20 }, (_, index) => ({
          path: `src/file-${String(index + 1)}.ts`,
          viewed: false,
          generated: false,
        })),
        totalCount: 43,
        discovering: true,
      };
    },
    __phSetDiscoveryComplete: () => {
      snapshot = {
        ...snapshot,
        files: [
          { path: "src/example.ts", viewed: false, generated: false },
          { path: "dist/example.js", viewed: false, generated: true },
        ],
        totalCount: 2,
        discovering: false,
      };
    },
  });
}
