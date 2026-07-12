# PatchHarbour Requirements

## Product

PatchHarbour is a Chrome 116+ Manifest V3 extension for GitHub pull-request Files Changed pages. It makes the extension side panel available on matching pages and lets users deterministically manage GitHub's native Viewed state in bulk.

## Accepted Decisions

- Chrome requires a user gesture to open a side panel. PatchHarbour therefore enables itself automatically and opens from the toolbar or an injected page button.
- Use explicit **Mark viewed** and **Mark unviewed** operations; never ambiguous toggling.
- Remember the GitHub "Hide viewed files" preference globally and apply it when a Files Changed page is discovered.
- Plain patterns are globs; slash-delimited patterns are regular expressions. Both match the complete repository-relative path and invalid patterns cannot run.
- Sync named patterns with `chrome.storage.sync`. A saved pattern stores a name and expression, not an action.
- Detect generated files only from GitHub's rendered metadata.
- Operate only on files discoverable in GitHub's current DOM. Clearly warn when the page appears partial or virtualized.
- Preview every operation, skip already-correct files, process sequentially with progress/cancellation, and require confirmation above 20 mutations.
- No telemetry, remote service, GitHub API, or authentication. Request only side-panel, storage, and narrowly scoped GitHub access.
- Use TypeScript, Preact, Vite, strict typing, and replaceable Chrome/GitHub adapters.
- Use a compact GitHub-native light/dark UI with harbour-blue accents and a lighthouse/patch icon family.

## Scope

### In scope

- Recognize `https://github.com/<owner>/<repo>/pull/<number>/changes` including SPA navigation.
- Enable/disable the extension side panel per tab and inject/remove a page-open control.
- Discover visible file paths, Viewed controls/states, and generated metadata through semantic DOM selectors.
- Synchronize discovered state between content script and panel.
- Apply and verify GitHub's native Hide viewed files setting.
- Validate glob/regex input, preview matches, and set matching files viewed/unviewed.
- Create, rename/update, run, and remove named patterns.
- Mark currently discoverable generated files viewed/unviewed.
- Report progress, cancellation, skipped files, failures, partial discovery, empty matches, and unsupported DOM.
- Accessible keyboard-operable UI, responsive panel layout, light/dark themes, icons, documentation, CI, and packaged build.

### Out of scope

- Firefox, Safari, or non-Chromium manifests.
- Automatic side-panel opening without a user gesture.
- GitHub API access, credentials, private data extraction, telemetry, or remote services.
- Forcing GitHub to load virtualized files, parsing `.gitattributes`, or guaranteeing coverage of undiscoverable files.
- Compatibility shims for obsolete GitHub Files Changed experiences.

## Behavioral Contracts

1. URL matching is strict and disables all page integration after navigation away.
2. The content script owns DOM reads and real `.click()` mutations. The panel never reaches into page DOM.
3. A desired-state plan contains only discovered files whose current state differs from the requested state.
4. Mutations run sequentially and each state is re-read after clicking; individual failures are surfaced and do not silently pass.
5. Cancellation stops before the next mutation; already completed mutations remain completed.
6. The global Hide viewed preference is persisted and reconciled only when the native GitHub control can be identified.
7. Duplicate saved names are rejected case-insensitively; names and patterns are trimmed and must be non-empty.
8. Regex uses JavaScript syntax with no flags in version 1. `/.../` is regex; every other expression is glob.
9. Generated-file operations are disabled when no generated metadata is discoverable and explain why.
10. A visible warning identifies partial/virtualized discovery when detectable; all result counts are explicitly “discovered files.”
11. Each snapshot carries a normalized PR route and monotonically increasing discovery revision. A preview is executable only against the same route and revision; navigation, relevant DOM replacement, or content disconnect aborts before the next click and invalidates the preview. Operation IDs deduplicate messages, and a reconnect obtains a fresh snapshot rather than assuming an in-flight result.
12. The Hide viewed preference has separate desired and observed states. Only an explicit PatchHarbour control change persists the desired value. Reconciliation uses a bounded wait and re-read; missing controls or failed verification retain the desired value but expose unsupported/failed observed state. A native GitHub change updates observed state but is reconciled to the global desired value on the next page initialization, not immediately fought during the same session.
13. Discovery completeness is one of `complete`, `partial`, `unknown`, or `unsupported`. A trustworthy rendered total equal to the unique discovered-file count with no virtualization/load-more marker produces `complete`. Known virtualization/load-more markers or a rendered total-versus-discovered count mismatch produce `partial`; ordinary successful discovery without a trustworthy total is `unknown`; adapter failure is `unsupported`. Actions remain available for `complete`, `partial`, and `unknown`, always labeled with discovered counts and stronger warnings for `partial`/`unknown`; they are disabled for `unsupported`.
14. Saved patterns use a versioned storage envelope and stable generated IDs. Writes report success only after the Chrome callback/promise succeeds; quota and runtime failures remain visible without discarding the last confirmed state. `storage.onChanged` replaces local state with the newly confirmed envelope. Unknown future schema versions are rejected with a recoverable reset/export-free diagnostic; version 1 has no legacy migration.

## Non-functional Requirements

- Minimal permissions and no unsafe HTML injection.
- Strict TypeScript, lint, formatting, unit/DOM/integration tests, production build, package audit, and extension E2E gates.
- DOM selectors remain isolated behind a small adapter and are covered by representative fixtures.
- Core matching and operation planning remain pure and independently testable.
- Bulk operations remain responsive and cancellable.

## Acceptance Criteria

- [ ] Extension loads unpacked in Chrome 116+ and is enabled only on Files Changed routes.
- [ ] Toolbar and injected button open the side panel through a user gesture.
- [ ] Global Hide viewed preference is persisted, applied, and reflected accurately.
- [ ] Glob and regex previews, validation, viewed/unviewed actions, and zero-match behavior work.
- [ ] Saved-pattern CRUD persists through `chrome.storage.sync` and remains usable after reload.
- [ ] Generated-file actions use rendered metadata and communicate unavailable/partial cases.
- [ ] Bulk actions preview, confirm above 20 changes, report progress/failures, cancel, and skip correct states.
- [ ] SPA navigation initializes and tears down integration without duplicate controls or observers.
- [ ] Stale previews and in-flight operations abort safely across route, DOM-revision, disconnect, and reconnect events.
- [ ] Desired/observed filter state and storage quota/runtime/concurrent-change failures are accurately represented.
- [ ] Automated quality gates and CI pass; manual Chrome test on the supplied PR is completed with changed states restored.

## Decisions and Questions

All product questions raised during the design interview are resolved above. The user accepted each recommended answer on 2026-07-12 and authorized implementation after plan review. The manual target is `https://github.com/realityforge/braid/pull/8/changes`; Chrome must have access to the public page. Validation will record a small chosen file set and its pre-test Viewed states, restore those states, and re-read them. If GitHub removes or makes the PR unusable, the local fixture E2E remains required and the unavailable live check is reported rather than silently substituted.
