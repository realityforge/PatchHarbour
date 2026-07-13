# Chrome Web Store Listing Draft

## Single purpose

Bulk-manage GitHub pull-request Viewed state from a Chrome side panel.

## Detailed description

PatchHarbour helps reviewers manage GitHub's native Viewed state across a pull
request without requiring a GitHub token or sending review data to an external
service.

- Match repository-relative paths with globs or regular expressions.
- Save named patterns with Chrome Sync.
- Mark matching or GitHub-identified generated files viewed or unviewed.
- Toggle viewed-file filtering and ignored whitespace.
- Discover virtualized diffs before allowing bulk changes.
- Preview, confirm, monitor, and cancel bulk operations.

PatchHarbour processes GitHub's rendered Files Changed interface locally. See
the privacy policy and permission justifications before installation.

## Dashboard fields

- Category: Developer Tools
- Language: English
- Homepage: `https://github.com/realityforge/PatchHarbour`
- Support URL: `https://github.com/realityforge/PatchHarbour/issues`
- Privacy policy: `https://github.com/realityforge/PatchHarbour/blob/main/PRIVACY.md`
- Contact: `peter@realityforge.org`
- Mature content: No
- Recommended first beta distribution: Private / trusted testers

## Permission justifications

Use the text in [permissions.md](permissions.md). The dashboard privacy answers
must match [PRIVACY.md](../PRIVACY.md): website content is processed locally;
saved patterns and the Hide viewed preference use Chrome Sync; no data is sent
to the developer.

## Required assets

Official Chrome documentation checked on 13 July 2026 requires:

- packaged 128×128 PNG icon;
- at least one screenshot, up to five, at 1280×800 or 640×400 pixels; and
- a 440×280 PNG or JPEG small promotional tile.

The repository contains three 640×400 actual-UI screenshots covering discovery
progress, generated actions, matching, and saved patterns, plus
`store-assets/small-promo-440x280.png`. The packaged store icon is
`public/icons/icon-128.png`. The maintainer should give the promotional tile a
final visual approval before store submission.

Sources: [Complete your listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/),
[Supplying images](https://developer.chrome.com/docs/webstore/images/), and
[Listing requirements](https://developer.chrome.com/docs/webstore/program-policies/listing-requirements/).
