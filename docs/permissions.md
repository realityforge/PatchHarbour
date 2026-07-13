# Permission Justifications

## API permissions

- `sidePanel`: displays PatchHarbour's review controls beside GitHub.
- `storage`: synchronizes saved patterns and the Hide viewed preference through
  Chrome and removes legacy pre-release local cache entries.

## GitHub pull-request access

PatchHarbour's declared content-script and host patterns cover GitHub.com
pull-request pages. GitHub navigates between Conversation, Commits, Checks, and
Files Changed without necessarily loading a new document. PR-wide injection is
therefore required for PatchHarbour to detect entry into Files Changed and to
disable and close its panel immediately when the user leaves it.

All file discovery and mutation remains route-gated to URLs shaped like
`https://github.com/owner/repository/pull/123/changes`. PatchHarbour does not
request access to other GitHub pages or other websites.

Chrome match-pattern host permissions do not support meaningful path-level
permission narrowing; path components are relevant to content-script matching
but ignored for host-permission scope. The current patterns are retained to
preserve GitHub SPA entry behavior and tab URL visibility used to enable the
side panel.
