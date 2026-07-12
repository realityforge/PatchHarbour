export interface PullRequestRoute {
  readonly owner: string;
  readonly repository: string;
  readonly pullNumber: number;
  readonly key: string;
}

const ROUTE_PATTERN = /^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d*)\/changes\/?$/;

export function parsePullRequestRoute(
  value: string | URL,
): PullRequestRoute | null {
  let url: URL;

  try {
    url = typeof value === "string" ? new URL(value) : value;
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.hostname !== "github.com") {
    return null;
  }

  const match = ROUTE_PATTERN.exec(url.pathname);
  if (!match) {
    return null;
  }

  const [, owner, repository, pullNumberText] = match;
  if (!owner || !repository || !pullNumberText) {
    return null;
  }

  const pullNumber = Number(pullNumberText);
  const key = `${owner}/${repository}/pull/${String(pullNumber)}/changes`;

  return { owner, repository, pullNumber, key };
}

export function isPullRequestChangesUrl(value: string | URL): boolean {
  return parsePullRequestRoute(value) !== null;
}
