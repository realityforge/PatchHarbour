# Beta Readiness Test Strategy

## Layers

- Unit: path patterns, routes, plans, persistence validation, URL state, and DOM
  adapter behavior under deterministic fixtures.
- Content integration: discovery settling, virtualization replacement, preview,
  execution, failures, cancellation, concurrency, and route generations.
- Panel integration: status announcements, busy/cancelling states, filter and
  whitespace reload contracts, saved patterns, and operation results.
- Extension smoke: MV3 load, service worker, packaged panel, and opener port
  lifecycle where Chrome APIs are required.
- Manual signed-in regression: one small PR and one genuinely virtualized PR,
  restoring all mutated Viewed states afterward.

## Coverage

- Retain global 85% thresholds for statements, branches, functions, and lines.
- Add per-file floors for central extracted logic once integration seams exist.
- Do not count thin Chrome/Vite entrypoints merely to inflate the percentage;
  validate them through Playwright and extension smoke tests.

## Release Artifact Checks

- Manifest/package/version consistency.
- Allowlisted ZIP contents with `manifest.json` at the root.
- No source maps or unexpected files.
- All manifest references resolve within the package.
- Size and SHA-256 are reported deterministically.
