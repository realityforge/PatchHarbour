import { describe, expect, it } from "vitest";

import {
  compilePathPattern,
  isPullRequestChangesUrl,
  isPlanCurrent,
  parsePullRequestRoute,
  planViewedState,
  validateSavedPattern,
  validateSavedPatternsEnvelope,
} from "./index";

describe("pull request routes", () => {
  it("parses only GitHub Files Changed routes", () => {
    expect(
      parsePullRequestRoute(
        "https://github.com/realityforge/braid/pull/8/changes?diff=split",
      ),
    ).toEqual({
      owner: "realityforge",
      repository: "braid",
      pullNumber: 8,
      key: "realityforge/braid/pull/8/changes",
    });
    expect(
      parsePullRequestRoute("http://github.com/a/b/pull/1/changes"),
    ).toBeNull();
    expect(
      parsePullRequestRoute("https://github.com/a/b/pull/1/files"),
    ).toBeNull();
    expect(
      parsePullRequestRoute("https://github.example/a/b/pull/1/changes"),
    ).toBeNull();
    expect(parsePullRequestRoute("not a URL")).toBeNull();
    expect(
      parsePullRequestRoute(new URL("https://github.com/a/b/pull/2/changes/")),
    ).toMatchObject({ pullNumber: 2 });
    expect(
      isPullRequestChangesUrl("https://github.com/a/b/pull/2/changes"),
    ).toBe(true);
  });
});

describe("path patterns", () => {
  it("matches globs against the complete path", () => {
    const result = compilePathPattern(" **/*.generated.ts ");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.kind).toBe("glob");
    expect(result.matches("src/model.generated.ts")).toBe(true);
    expect(result.matches("model.generated.ts")).toBe(true);
    expect(result.matches("src/model.ts")).toBe(false);
  });

  it("supports slash-delimited JavaScript regex without flags", () => {
    const result = compilePathPattern("/\\.generated\\.(ts|js)$/");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.kind).toBe("regex");
    expect(result.matches("src/a.generated.js")).toBe(true);
    expect(compilePathPattern("/[invalid/").ok).toBe(false);
    expect(compilePathPattern("   ").ok).toBe(false);
  });

  it("supports single-character and recursive globs", () => {
    const single = compilePathPattern("src/?.ts");
    const recursive = compilePathPattern("src/**test.ts");
    expect(single.ok && single.matches("src/a.ts")).toBe(true);
    expect(single.ok && single.matches("src/ab.ts")).toBe(false);
    expect(recursive.ok && recursive.matches("src/unit/test.ts")).toBe(true);
  });
});

describe("saved patterns", () => {
  it("trims entries and rejects case-insensitive duplicate names", () => {
    const saved = { id: "one", name: "Generated", expression: "**/*.gen.ts" };
    expect(
      validateSavedPattern(
        { id: " two ", name: " Docs ", expression: " docs/** " },
        [saved],
      ),
    ).toEqual({
      ok: true,
      pattern: { id: "two", name: "Docs", expression: "docs/**" },
    });
    expect(
      validateSavedPattern(
        { id: "two", name: " generated ", expression: "x" },
        [saved],
      ),
    ).toMatchObject({
      ok: false,
      field: "name",
    });
    expect(
      validateSavedPattern(
        { id: "two", name: "Other", expression: "/[invalid/" },
        [saved],
      ),
    ).toMatchObject({
      ok: false,
      field: "expression",
    });
  });

  it("rejects malformed and future storage envelopes", () => {
    expect(validateSavedPatternsEnvelope(null).ok).toBe(false);
    expect(validateSavedPatternsEnvelope({ version: 2, patterns: [] }).ok).toBe(
      false,
    );
    expect(
      validateSavedPatternsEnvelope({
        version: 1,
        patterns: [{ id: "", name: "x", expression: "x" }],
      }).ok,
    ).toBe(false);
    expect(validateSavedPatternsEnvelope({ version: 1, patterns: [] })).toEqual(
      {
        ok: true,
        envelope: { version: 1, patterns: [] },
      },
    );
    expect(validateSavedPatternsEnvelope({ version: 1, patterns: {} }).ok).toBe(
      false,
    );
    expect(
      validateSavedPatternsEnvelope({ version: 1, patterns: [null] }).ok,
    ).toBe(false);
    expect(
      validateSavedPatternsEnvelope({
        version: 1,
        patterns: [
          { id: "a", name: "A", expression: "a" },
          { id: " a ", name: "B", expression: "b" },
        ],
      }).ok,
    ).toBe(false);
  });

  it("requires every saved-pattern field", () => {
    expect(
      validateSavedPattern({ id: " ", name: "A", expression: "a" }),
    ).toMatchObject({ field: "id" });
    expect(
      validateSavedPattern({ id: "a", name: " ", expression: "a" }),
    ).toMatchObject({ field: "name" });
    expect(
      validateSavedPattern({ id: "a", name: "A", expression: " " }),
    ).toMatchObject({ field: "expression" });
    expect(
      validateSavedPatternsEnvelope({
        version: 1,
        patterns: [{ id: 1, name: "A", expression: "a" }],
      }).ok,
    ).toBe(false);
  });
});

describe("desired-state planning", () => {
  const files = [
    { path: "src/a.ts", viewed: false, generated: false },
    { path: "src/b.ts", viewed: true, generated: false },
    { path: "src/generated.ts", viewed: false, generated: true },
  ];

  it("plans only matched files whose state differs", () => {
    const plan = planViewedState({
      routeKey: "a/b/pull/1/changes",
      revision: 4,
      operationId: "op-1",
      files,
      desiredState: "viewed",
      matches: (file) => !file.generated,
    });
    expect(plan).toMatchObject({
      discoveredCount: 3,
      matchedCount: 2,
      skippedCount: 1,
      requiresConfirmation: false,
    });
    expect(plan.mutations).toEqual([
      { path: "src/a.ts", desiredState: "viewed" },
    ]);
    expect(isPlanCurrent(plan, { routeKey: plan.routeKey, revision: 4 })).toBe(
      true,
    );
    expect(isPlanCurrent(plan, { routeKey: plan.routeKey, revision: 5 })).toBe(
      false,
    );
  });

  it("requires confirmation only above the threshold", () => {
    const input = {
      routeKey: "a/b/pull/1/changes",
      revision: 1,
      operationId: "op",
      files,
      desiredState: "viewed" as const,
    };
    expect(
      planViewedState({ ...input, confirmationThreshold: 2 })
        .requiresConfirmation,
    ).toBe(false);
    expect(
      planViewedState({ ...input, confirmationThreshold: 1 })
        .requiresConfirmation,
    ).toBe(true);
  });
});
