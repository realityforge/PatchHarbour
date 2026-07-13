export const DISCOVERY_MAX_DURATION_MS = 15_000;
export const DISCOVERY_MAX_STALLED_PASSES = 3;

export interface DiscoverySweepOptions {
  readonly collect: () => number;
  readonly isComplete: () => boolean;
  readonly isCurrent: () => boolean;
  readonly readScrollHeight: () => number;
  readonly readViewportHeight: () => number;
  readonly readScrollY: () => number;
  readonly scrollTo: (top: number) => void;
  readonly settle: () => Promise<void>;
  readonly now?: () => number;
  readonly maxDurationMs?: number;
  readonly maxStalledPasses?: number;
  readonly restoreScroll?: boolean;
}

export type DiscoverySweepResult =
  "complete" | "stalled" | "timed-out" | "aborted";

export async function sweepVirtualizedFiles({
  collect,
  isComplete,
  isCurrent,
  readScrollHeight,
  readViewportHeight,
  readScrollY,
  scrollTo,
  settle,
  now = Date.now,
  maxDurationMs = DISCOVERY_MAX_DURATION_MS,
  maxStalledPasses = DISCOVERY_MAX_STALLED_PASSES,
  restoreScroll = true,
}: DiscoverySweepOptions): Promise<DiscoverySweepResult> {
  const originalScrollY = readScrollY();
  const deadline = now() + maxDurationMs;
  let stalledPasses = 0;
  let previousCount = collect();

  try {
    while (isCurrent() && now() < deadline) {
      const step = Math.max(1, readViewportHeight());
      let top = 0;
      while (isCurrent() && now() < deadline) {
        scrollTo(top);
        await settle();
        collect();
        if (isComplete()) return "complete";

        const lastTop = Math.max(0, readScrollHeight() - step);
        if (top >= lastTop) break;
        top = Math.min(top + step, lastTop);
      }

      if (!isCurrent()) return "aborted";
      if (now() >= deadline) return "timed-out";

      const currentCount = collect();
      stalledPasses = currentCount > previousCount ? 0 : stalledPasses + 1;
      previousCount = currentCount;
      if (stalledPasses >= maxStalledPasses) return "stalled";
    }
    return isCurrent() ? "timed-out" : "aborted";
  } finally {
    if (restoreScroll) scrollTo(originalScrollY);
  }
}
