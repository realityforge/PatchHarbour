# PatchHarbour

PatchHarbour is a privacy-first Chrome side-panel extension for bulk-managing GitHub pull-request **Viewed** state. It works through GitHub's rendered controls, never asks for a token, and never sends review data elsewhere.

## Features

- Persist GitHub's Hide viewed files preference globally.
- Match repository-relative paths with globs (`**/*.generated.ts`) or slash-delimited JavaScript regex (`/\.generated\.(ts|js)$/`).
- Save named patterns through Chrome profile sync.
- Mark matching or GitHub-identified generated files viewed or unviewed.
- Preview deterministic changes, skip correct states, confirm large operations, show progress, and cancel between files.
- Eagerly discover progressive diff regions, report discovered/total progress, and preserve generated-file identity while reviewing a PR.

Chrome requires a user gesture to open an extension side panel. PatchHarbour becomes available automatically on Files Changed pages and opens from its toolbar icon or the injected **Open PatchHarbour** button.

## Install from source

Requires Node 22 and Chrome 116 or newer.

```sh
npm ci
npm run build
```

Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the generated `dist` directory. Visit a URL shaped like `https://github.com/owner/repository/pull/123/changes`.

Beta archive installation, updating, rollback, data deletion, and support are
documented in the [beta guide](docs/beta.md).

## Development

```sh
npm run format
npm run check
npm run test:e2e
```

`npm run check` verifies formatting, lint, strict types, coverage, the production manifest/artifact, and high-severity dependency advisories. The E2E suite requires Playwright Chromium and a display (CI uses Xvfb).

## Architecture

- `src/domain`: pure URL, pattern, persistence-schema, and desired-state planning rules.
- `src/github`: replaceable semantic DOM adapter.
- `src/content`: page lifecycle, opener, preview, mutation, progress, and cancellation.
- `src/background`: tab-scoped side-panel availability.
- `src/platform`: Chrome storage wrapper.
- `src/panel`: Preact UI.

GitHub can virtualize large diffs, so PatchHarbour progressively visits rendered diff regions while preserving the user's scroll position. It reports discovered/total progress and never scrapes private APIs or reproduces Linguist rules.

## Privacy and permissions

The extension has no analytics, remote service, or GitHub API integration. `sidePanel` opens its interface and `storage` saves preferences and named patterns. PatchHarbour runs on GitHub pull-request pages so it can follow GitHub's client-side navigation, but activates review behavior only on Files Changed routes. See the [privacy policy](PRIVACY.md) and [permission justifications](docs/permissions.md).

## Known limitations

- PatchHarbour depends on GitHub's rendered Files Changed interface. GitHub UI changes can temporarily prevent discovery or Viewed-state updates.
- GitHub virtualizes large diffs. PatchHarbour disables unsafe bulk actions when GitHub stops exposing files; viewed files hidden by preference are handled through action-specific discovery.
- Generated-file actions use GitHub's displayed metadata and may not include generated files that GitHub has not rendered. Generated-file identity is rediscovered after a page reload.
- PatchHarbour supports GitHub.com in Chrome 116 or newer; GitHub Enterprise Server and other browsers are not currently supported.

## Testing real pull requests

Viewed state belongs to the signed-in GitHub account. Before a manual mutation test, record a small file set and its initial state, perform deterministic actions, then restore and re-read every state.

Before publishing a release, also complete the
[native side-panel smoke check](docs/native-side-panel-smoke.md) against the
packaged ZIP.
