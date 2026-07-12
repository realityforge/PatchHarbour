import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "dist");
const manifest = JSON.parse(
  await readFile(resolve(root, "manifest.json"), "utf8"),
);

if (
  manifest.manifest_version !== 3 ||
  manifest.minimum_chrome_version !== "116"
) {
  throw new Error("Manifest must target MV3 and Chrome 116.");
}

const permissions = [...manifest.permissions].sort().join(",");
if (permissions !== "sidePanel,storage")
  throw new Error(`Unexpected permissions: ${permissions}`);

const expectedHosts = [
  "https://github.com/*/*/pull/*",
  "https://github.com/*/*/pull/*/*",
];
if (manifest.host_permissions.join(",") !== expectedHosts.join(",")) {
  throw new Error(
    "Host permissions are broader than GitHub Files Changed pages.",
  );
}
if (manifest.side_panel !== undefined) {
  throw new Error("Manifest must not define a global side panel fallback.");
}

const required = [
  "background.js",
  "content.js",
  "content-loader.js",
  "panel.html",
  ...[16, 32, 48, 128].map((size) => `icons/icon-${size}.png`),
];
await Promise.all(required.map((file) => access(resolve(root, file))));
console.log(`Validated MV3 artifact with ${required.length} required files.`);
