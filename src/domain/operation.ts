export type DesiredViewedState = "viewed" | "unviewed";
export type DiscoveryCompleteness =
  "complete" | "partial" | "unknown" | "unsupported";

export interface DiscoveredFile {
  readonly path: string;
  readonly viewed: boolean;
  readonly generated: boolean;
}

export interface PlannedMutation {
  readonly path: string;
  readonly desiredState: DesiredViewedState;
}

export interface MutationPlan {
  readonly routeKey: string;
  readonly revision: number;
  readonly operationId: string;
  readonly discoveredCount: number;
  readonly matchedCount: number;
  readonly skippedCount: number;
  readonly mutations: readonly PlannedMutation[];
  readonly requiresConfirmation: boolean;
}

export interface PlanMutationInput {
  readonly routeKey: string;
  readonly revision: number;
  readonly operationId: string;
  readonly files: readonly DiscoveredFile[];
  readonly desiredState: DesiredViewedState;
  readonly matches?: (file: DiscoveredFile) => boolean;
  readonly confirmationThreshold?: number;
}

export function planViewedState(input: PlanMutationInput): MutationPlan {
  const matches = input.matches ?? (() => true);
  const desiredViewed = input.desiredState === "viewed";
  const matched = input.files.filter(matches);
  const mutations = matched
    .filter((file) => file.viewed !== desiredViewed)
    .map((file) => ({ path: file.path, desiredState: input.desiredState }));
  const threshold = input.confirmationThreshold ?? 20;

  return {
    routeKey: input.routeKey,
    revision: input.revision,
    operationId: input.operationId,
    discoveredCount: input.files.length,
    matchedCount: matched.length,
    skippedCount: matched.length - mutations.length,
    mutations,
    requiresConfirmation: mutations.length > threshold,
  };
}

export function isPlanCurrent(
  plan: Pick<MutationPlan, "routeKey" | "revision">,
  snapshot: { readonly routeKey: string; readonly revision: number },
): boolean {
  return (
    plan.routeKey === snapshot.routeKey && plan.revision === snapshot.revision
  );
}
