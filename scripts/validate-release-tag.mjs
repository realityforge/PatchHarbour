import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const packageJson = JSON.parse(await readFile(resolve(root, "package.json")));
const tag = process.env.GITHUB_REF_NAME ?? process.argv[2];
if (!tag) throw new Error("Release tag is required.");
const expected = `v${packageJson.version}`;
if (tag !== expected)
  throw new Error(`Release tag must be ${expected}, got ${tag}.`);
console.log(`Validated release tag ${tag}.`);
