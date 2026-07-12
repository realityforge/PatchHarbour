# PatchHarbour Implementation Plan

## Phase Sequence

1. Scaffold the typed MV3 build, manifest, icons, formatting/lint/type/test tooling, and CI.
2. Implement pure URL, pattern, saved-pattern, and desired-state domain logic with unit tests.
3. Implement the GitHub DOM adapter, SPA lifecycle, sequential mutation engine, fixtures, and contract tests.
4. Implement Chrome messaging/storage/side-panel coordination and integration tests.
5. Build the polished Preact side panel and injected opener with accessibility and component tests.
6. Add extension E2E coverage, package verification, documentation, and full quality gates.
7. Run independent implementation alignment review, resolve findings, then manually validate in Chrome on the supplied GitHub PR and restore any changed Viewed states.

## Architecture

- `src/domain`: pure URL parsing, matcher compilation, saved-pattern validation, desired-state planning, message contracts.
- `src/github`: the only GitHub DOM knowledge; semantic discovery, filter reconciliation, mutation verification, SPA lifecycle.
- `src/content`: content-script orchestration and runtime messaging; owns the injected opener.
- `src/background`: ephemeral service-worker coordination and tab-scoped side-panel enablement.
- `src/panel`: Preact UI and Chrome adapter; never reads GitHub DOM directly.
- `src/platform`: typed wrappers around Chrome storage/runtime APIs.
- `tests/fixtures`: sanitized representative GitHub DOM contracts.

## High-risk Areas

- GitHub DOM churn and virtualization:
  - Impact: discovery or mutation may be incomplete or unsupported.
  - Mitigation: one semantic adapter, fixture contracts, verified clicks, explicit unsupported/partial states, no hashed selectors.
- Side-panel browser restrictions:
  - Impact: automatic opening is impossible and gesture calls may fail.
  - Mitigation: toolbar and injected user-gesture entry points, Chrome 116 minimum, E2E and manual Chrome validation.
- Real-account Viewed-state mutation:
  - Impact: manual testing changes user state.
  - Mitigation: snapshot a small set, perform deterministic action, restore and verify before closeout.
- Bulk mutation interruption:
  - Impact: partially applied result.
  - Mitigation: preview, confirmation threshold, sequential idempotent planner, progress, cancel between files, explicit summary.
- Stale cross-context operations:
  - Impact: a preview or click plan can apply after SPA navigation or DOM replacement.
  - Mitigation: route/revision/operation identity on every command, invalidation on relevant discovery change, abort-on-disconnect, and race-focused integration/E2E tests.

## Quality Gates

Use the current Node 22 LTS line pinned in `.nvmrc` and CI, npm with a committed lockfile, and the Playwright-managed Chromium version locked by that lockfile. The package scripts will expose one full local gate (`npm run check`) that runs formatting verification, lint with zero warnings, strict type checking, unit/component/DOM/integration tests with 90% line/function/statement and 85% branch coverage, production build, a custom manifest/artifact validator, and `npm audit --audit-level=high`. Audit exceptions require a documented, expiry-dated allowlist; none is planned initially. Playwright extension E2E is a separate CI gate because it requires Chromium. CI also downloads the pinned official Chrome for Testing 116 stable binary and runs an unpacked-extension startup/manifest/side-panel smoke test under Xvfb. Current installed Chrome remains the full manual runtime target; the 116 gate proves the documented minimum loads and exposes the required API without claiming full historical behavioral parity.

CI will run on pushes and pull requests with least-privilege permissions, `npm ci`, dependency caching, pinned Node major version, concurrency cancellation, full checks, E2E, and upload the validated unpacked extension artifact.

## Completion Criteria

- Every requirement and task acceptance criterion is satisfied.
- Narrow tests and full gates pass, with validation recorded on the task board.
- Independent implementation review has no actionable findings.
- The packaged extension is exercised in Chrome against the supplied PR and all test mutations are restored.
- Final changed-file/diff inspection contains no scratch files, debugging output, or unrelated changes.
