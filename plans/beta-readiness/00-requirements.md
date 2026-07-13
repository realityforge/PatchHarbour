# Beta Readiness Requirements

## Objective

Prepare PatchHarbour for a safe, reviewable first public beta without publishing
or pushing it. Preserve the current simple architecture and commit each coherent
slice independently.

## Product Safety

- Discover virtualized pull-request files until GitHub's total is reached or a
  bounded stall is reported honestly.
- Mount and verify each target file before changing its Viewed state.
- Prevent silent partial bulk operations.
- Surface success, no-op, cancellation, timeout, and failure results accessibly.
- Use typed message failures, serialize operations, and make cancellation state
  authoritative.
- Keep generated-file identity correct when the PR revision changes.

## Verification

- Cover the core content/panel workflows with realistic sanitized GitHub DOM
  fixtures.
- Cover panel/opener connection lifecycle and whitespace URL navigation.
- Expand coverage toward extracted browser-facing logic and enforce useful
  per-file as well as global thresholds.

## Release Preparation

- Produce a deterministic store ZIP without source maps and validate its exact
  contents, version, references, size, and root layout.
- Prepare tag-driven release automation without publishing to Chrome Web Store.
- Keep manifest/package/tag versions consistent and support beta-facing
  `version_name`.
- Minimize or explicitly justify GitHub host access without breaking SPA entry.
- Add a store-ready privacy policy and beta lifecycle/support documentation.
- Complete the collateral tracked by GitHub issue #1 after the UI stabilizes.

## Constraints and Decisions

- Do not update `CHANGELOG.md` during implementation. Release preparation moves
  release notes into it only when an actual release is performed.
- Do not push, publish a GitHub release, or submit to Chrome Web Store without a
  separate explicit request.
- Use `peter@realityforge.org` as the existing project security/support contact.
- Keep only one implementation task active and commit every completed task.
- Remove this plan tree in a final deletion-only commit after implementation
  review, because CI requires `plans/` to be empty.

## Open Questions

No blocking questions. Store publication credentials, final listing ownership,
and the decision to create the first release remain outside this implementation.
The user approved implementation of this plan on 2026-07-13. A signed-in manual
mutation check will be requested only at the final release-candidate gate.
