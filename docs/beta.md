# Beta Installation and Support

## Install or update

Download the ZIP and matching `.sha256` file from the draft GitHub release.
Verify the checksum, extract the ZIP, open `chrome://extensions`, enable
Developer mode, and choose **Load unpacked**. Select the extracted directory
that contains `manifest.json`.

To update a beta installation, verify and extract the newer archive over a new
directory, select the existing PatchHarbour entry in `chrome://extensions`, and
use **Load unpacked** with the new directory. Confirm the version on the
extension details page before deleting the previous directory.

## Roll back

Keep the previous verified archive. Remove or disable the current unpacked
entry, extract the earlier archive into a separate directory, and load that
directory. Recheck any Viewed states changed during the affected session.

## Remove data and uninstall

Remove saved patterns individually in the panel. For complete removal, remove
PatchHarbour from `chrome://extensions`; Chrome deletes its local extension
storage. If Chrome Sync is enabled, review or clear synchronized browser data in
the associated Google account as described in [PRIVACY.md](../PRIVACY.md).

## Report a beta problem

Use the repository issue tracker for ordinary bugs. Include:

- PatchHarbour version from `chrome://extensions`;
- Chrome version and operating system;
- the GitHub URL shape and discovered/total count (redact private names);
- expected and observed behavior; and
- relevant extension errors or screenshots without private source content.

Report suspected vulnerabilities privately as described in
[SECURITY.md](../SECURITY.md). Support contact: `peter@realityforge.org`.
