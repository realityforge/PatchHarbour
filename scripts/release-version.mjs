export function chromeVersionFor(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version);
  if (!match) throw new Error(`Unsupported release version: ${version}`);
  const parts = match.slice(1).filter((value) => value !== undefined);
  if (parts.some((value) => Number(value) > 65_535))
    throw new Error(`Chrome version component exceeds 65535: ${version}`);
  return parts.join(".");
}

export function assertManifestVersion(packageVersion, manifest) {
  const expected = chromeVersionFor(packageVersion);
  if (manifest.version !== expected)
    throw new Error(`Manifest version must be ${expected}.`);
  if (packageVersion.includes("-") && manifest.version_name !== packageVersion)
    throw new Error(`Manifest version_name must be ${packageVersion}.`);
  if (!packageVersion.includes("-") && manifest.version_name !== undefined)
    throw new Error("Stable manifests must omit version_name.");
}
