# Beta Readiness Implementation Plan

## Phase Sequence

1. Make operation results, errors, cancellation, and concurrency safe.
2. Replace discovery/mutation assumptions with a bounded virtualized workflow.
3. Add representative integration tests and strengthen coverage.
4. Harden manifest scope, privacy, packaging, versioning, and release automation.
5. Complete beta documentation and store collateral.
6. Run independent implementation review, full gates, and plan cleanup.

## Delivery Approach

- Execute one task at a time with minimal diffs.
- Validate iteratively with targeted checks.
- Run full gates before marking tasks complete.
- Keep plan/task board/docs aligned with code changes.
- Do not touch the changelog until a separately authorized release.
- Hard-block bulk operations until discovery is complete. A bounded stall is an
  actionable error, not permission to mutate a subset.

## Task Granularity Rules

- Keep each task independently verifiable and committed.
- Combine implementation, focused tests, and directly related documentation.
- Extract browser logic only when doing so materially improves testability.

## High-Risk Areas

- GitHub virtualizes and replaces diff DOM nodes.
  - Impact: silent omissions or mutations against the wrong file.
  - Mitigation: bounded settling, pathname verification, honest completeness,
    and sanitized virtualization fixtures.
- GitHub SPA navigation and native controls are not stable APIs.
  - Impact: stale state or broken filter/mutation operations.
  - Mitigation: generation guards, semantic adapter boundaries, typed errors,
    and integration tests.
- Chrome host matching may conflict with SPA entry behavior.
  - Impact: broader permission review or failure to activate after navigation.
  - Mitigation: test both direct and SPA entry before changing manifest scope;
    otherwise document the minimal technically necessary scope.
- Release automation can create external state.
  - Impact: accidental publication.
  - Mitigation: prepare and test packaging workflows locally; do not push,
    release, or submit without explicit authorization.

## Required Full Gates

```sh
npm run check
npm run test:e2e
npm run test:chrome-extension
test ! -d plans || test -z "$(find plans -type f -print -quit)"
```

The Chrome 116 job remains authoritative for the exact minimum browser binary;
local smoke tests use the available Chrome-for-Testing executable.

## Completion Criteria

- All task-board tasks completed with validation evidence and commit hashes.
- Independent implementation review has no unresolved blocking findings.
- Store/release artifacts can be created without external publication.
- Package/tag prereleases use SemVer such as `0.1.0-beta.1`; Chrome uses numeric
  `version: 0.1.0.1` and `version_name: 0.1.0-beta.1`.
- Full gates pass and the working tree is clean.
- The plan tree is removed in a separate final cleanup commit.
