# Native Side-Panel Release Smoke

Complete this check after the draft is created and before publishing the
release. Playwright covers the extension document and API boundary; this check
covers Chrome's native side-panel container.

## Preconditions

- Use the ZIP attached to the draft release, not a development `dist` folder.
- Confirm the draft's automated Chrome 116 check passed, then perform this
  native-UI check in current stable Chrome.
- Open a GitHub pull request's **Files changed** page without changing Viewed
  state.

Record the PatchHarbour version, Chrome version, operating system, test PR,
tester, date, and pass/fail result in the draft release before publication.

## Checklist

- [ ] The PatchHarbour toolbar action is enabled on **Files changed**.
- [ ] The toolbar action opens the native side panel and renders PatchHarbour.
- [ ] The injected **Open PatchHarbour** button also opens the native panel.
- [ ] The injected opener is hidden while the panel is open.
- [ ] Closing the native panel makes the injected opener reappear.
- [ ] Returning to **Files changed** after another PR tab reconnects the panel.
- [ ] Navigating away from the PR review route closes or disables the panel.
- [ ] The panel console contains no uncaught errors during this sequence.
- [ ] The discovered/total counter agrees with the test PR before sign-off.

Do not publish the release when any item fails. Attach a screenshot or sanitized
console output to the release or a linked issue, then repeat the complete check
after the fix.
