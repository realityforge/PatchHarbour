# PatchHarbour Privacy Policy

Effective: 13 July 2026

PatchHarbour's single purpose is to help users manage GitHub pull-request file
review state from a Chrome side panel.

## Data processed

PatchHarbour processes the following data only to provide its visible features:

- GitHub pull-request URLs and repository-relative changed-file paths;
- the rendered Viewed and generated-file state shown by GitHub;
- file patterns and names entered by the user; and
- the user's Hide viewed preference.

Pull-request content and review state are processed locally in the browser.
PatchHarbour has no analytics, advertising, developer-operated service, or
direct GitHub API integration. It does not sell user data or allow the developer
or other humans to read it.

## Storage and sharing

Saved pattern names and expressions and the Hide viewed preference use
`chrome.storage.sync`. Chrome may synchronize that data through the user's
Google account according to the user's Chrome Sync settings and Google's
privacy terms. PatchHarbour does not transmit it to any other party.

Generated-file identity is held in memory only for the current page session.
PatchHarbour does not persist repository paths or Viewed state. Legacy
pre-release generated-path cache entries are removed automatically.

## Retention and deletion

Users can remove individual saved patterns in the side panel. To remove all
PatchHarbour data, clear the extension's site data in Chrome or uninstall the
extension. Users who have Chrome Sync enabled should also review or clear their
synced browser data through their Google account if they want synchronized
copies removed.

## Permissions

PatchHarbour uses `sidePanel` to display its interface and `storage` for saved
patterns and preferences. It runs on GitHub pull-request pages so it remains
available across GitHub's client-side navigation, but it activates review
controls only on Files Changed routes.

The use of information received from Chrome APIs complies with the Chrome Web
Store User Data Policy, including its Limited Use requirements. Data is used
only for PatchHarbour's disclosed single purpose.

## Changes and contact

Material privacy changes will be reflected in this document and in the Chrome
Web Store listing before an affected release. Security concerns should follow
[SECURITY.md](SECURITY.md). Privacy questions can be sent to
`peter@realityforge.org`.
