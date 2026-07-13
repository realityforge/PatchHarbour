import { createHash } from "node:crypto";
import {
  readdir,
  readFile,
  rm,
  mkdir,
  writeFile,
  utimes,
} from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { assertManifestVersion } from "./release-version.mjs";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const release = resolve(root, "release");
const packageJson = JSON.parse(await readFile(resolve(root, "package.json")));
const manifest = JSON.parse(await readFile(resolve(dist, "manifest.json")));
assertManifestVersion(packageJson.version, manifest);

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(path)));
    else if (entry.isFile()) files.push(relative(dist, path));
    else throw new Error(`Unsupported package entry: ${path}`);
  }
  return files.sort();
}

const files = await filesUnder(dist);
const allowed =
  /^(?:manifest\.json|background\.js|content(?:-loader)?\.js|panel\.(?:html|js)|icons\/icon-(?:16|32|48|128)\.png|assets\/[a-z0-9-]+\.(?:js|css))$/i;
const unexpected = files.filter((file) => !allowed.test(file));
if (unexpected.length)
  throw new Error(`Unexpected store files: ${unexpected.join(", ")}`);
if (files.some((file) => file.endsWith(".map")))
  throw new Error("Store package contains source maps.");

const referenced = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
  ...(manifest.content_scripts ?? []).flatMap((entry) => entry.js ?? []),
].filter(Boolean);
for (const file of referenced)
  if (!files.includes(file))
    throw new Error(`Manifest reference is missing: ${file}`);
for (const resource of (manifest.web_accessible_resources ?? []).flatMap(
  (entry) => entry.resources ?? [],
)) {
  const pattern = new RegExp(
    `^${resource.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`,
  );
  if (!files.some((file) => pattern.test(file)))
    throw new Error(
      `Web-accessible resource has no package match: ${resource}`,
    );
}

const code = (
  await Promise.all(
    files
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFile(resolve(dist, file), "utf8")),
  )
).join("\n");
if (/\b(?:eval|Function)\s*\(|(?:import|from)\s*\(?["']https?:/u.test(code))
  throw new Error("Store package contains dynamic or remote code.");

await mkdir(release, { recursive: true });
const archive = resolve(release, `patchharbour-${packageJson.version}.zip`);
await rm(archive, { force: true });
const epoch = new Date("1980-01-01T00:00:00Z");
await Promise.all(
  files.map((file) => utimes(resolve(dist, file), epoch, epoch)),
);
const zip = spawnSync("zip", ["-X", "-q", archive, ...files], { cwd: dist });
if (zip.status !== 0) throw new Error(zip.stderr.toString() || "zip failed");
const bytes = await readFile(archive);
if (bytes.length > 2 * 1024 * 1024)
  throw new Error("Store package exceeds 2 MiB.");
const digest = createHash("sha256").update(bytes).digest("hex");
const checksum = `${digest}  ${basename(archive)}\n`;
await writeFile(`${archive}.sha256`, checksum);
console.log(`${relative(root, archive)} ${bytes.length} bytes ${digest}`);
