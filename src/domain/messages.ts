import type {
  DiscoveryCompleteness,
  DiscoveredFile,
  DesiredViewedState,
} from "./operation";

export interface PageSnapshot {
  readonly type: "page-snapshot";
  readonly routeKey: string;
  readonly revision: number;
  readonly completeness: DiscoveryCompleteness;
  readonly files: readonly DiscoveredFile[];
  readonly totalCount: number | null;
  readonly discovering: boolean;
  readonly whitespaceIgnored: boolean;
  readonly filter: {
    readonly desired: boolean;
    readonly observed: boolean | null;
    readonly status: "ready" | "unsupported" | "failed";
  };
}

export interface PreviewRequest {
  readonly type: "preview-request";
  readonly operationId: string;
  readonly routeKey: string;
  readonly revision: number;
  readonly desiredState: DesiredViewedState;
  readonly expression?: string;
  readonly generatedOnly?: boolean;
}

export interface ExecuteRequest {
  readonly type: "execute-request";
  readonly operationId: string;
  readonly routeKey: string;
  readonly revision: number;
}

export interface CancelRequest {
  readonly type: "cancel-request";
  readonly operationId: string;
}
export interface CancelResult {
  readonly type: "cancel-result";
  readonly operationId: string;
  readonly accepted: boolean;
}

export type PanelRequest = PreviewRequest | ExecuteRequest | CancelRequest;

export interface OperationPreview {
  readonly type: "operation-preview";
  readonly operationId: string;
  readonly changeCount: number;
  readonly skippedCount: number;
  readonly requiresConfirmation: boolean;
  readonly error?: string;
}
export interface OperationProgress {
  readonly type: "operation-progress";
  readonly operationId: string;
  readonly completed: number;
  readonly total: number;
  readonly path?: string;
  readonly done: boolean;
  readonly cancelled?: boolean;
  readonly failures?: readonly string[];
}
export interface FilterRequest {
  readonly type: "filter-request";
  readonly desired: boolean;
}
export interface OperationalFilterRequest {
  readonly type: "operational-filter-request";
  readonly desired: boolean | null;
}
export interface WhitespaceRequest {
  readonly type: "whitespace-request";
  readonly desired: boolean;
}
export interface RequestError {
  readonly type: "request-error";
  readonly requestType: ContentRequest["type"];
  readonly code: "unexpected-error";
  readonly message: string;
}
export type ContentRequest =
  | PanelRequest
  | FilterRequest
  | OperationalFilterRequest
  | WhitespaceRequest
  | { readonly type: "snapshot-request" };
export type ContentResponse =
  | PageSnapshot
  | OperationPreview
  | OperationProgress
  | CancelResult
  | RequestError
  | {
      readonly type: "filter-result";
      readonly ok: boolean;
      readonly error?: string;
    }
  | {
      readonly type: "whitespace-result";
      readonly ok: boolean;
      readonly error?: string;
    };
