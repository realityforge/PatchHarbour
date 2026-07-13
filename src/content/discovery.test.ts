import { describe, expect, it, vi } from "vitest";
import { sweepVirtualizedFiles } from "./discovery";

describe("virtualized file discovery", () => {
  it("accumulates replaced regions until the known total is reached", async () => {
    const files = new Set<string>();
    let top = 240;
    const visibleAt = new Map([
      [0, ["a", "b"]],
      [100, ["c", "d"]],
      [200, ["e"]],
    ]);

    await expect(
      sweepVirtualizedFiles({
        collect: () => files.size,
        isComplete: () => files.size === 5,
        isCurrent: () => true,
        readScrollHeight: () => 300,
        readViewportHeight: () => 100,
        readScrollY: () => top,
        scrollTo: (value) => {
          top = value;
        },
        settle: () => {
          for (const path of visibleAt.get(top) ?? []) files.add(path);
          return Promise.resolve();
        },
      }),
    ).resolves.toBe("complete");
    expect(files).toEqual(new Set(["a", "b", "c", "d", "e"]));
    expect(top).toBe(240);
  });

  it("stops after three full passes without progress", async () => {
    const scrollTo = vi.fn();
    await expect(
      sweepVirtualizedFiles({
        collect: () => 2,
        isComplete: () => false,
        isCurrent: () => true,
        readScrollHeight: () => 100,
        readViewportHeight: () => 100,
        readScrollY: () => 40,
        scrollTo,
        settle: () => Promise.resolve(),
      }),
    ).resolves.toBe("stalled");
    expect(scrollTo).toHaveBeenLastCalledWith(40);
  });

  it("aborts a stale route generation and restores scroll", async () => {
    let current = true;
    let top = 80;
    await expect(
      sweepVirtualizedFiles({
        collect: () => 0,
        isComplete: () => false,
        isCurrent: () => current,
        readScrollHeight: () => 200,
        readViewportHeight: () => 100,
        readScrollY: () => top,
        scrollTo: (value) => {
          top = value;
        },
        settle: () => {
          current = false;
          return Promise.resolve();
        },
      }),
    ).resolves.toBe("aborted");
    expect(top).toBe(80);
  });
});
