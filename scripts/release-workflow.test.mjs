import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");

test("draft releases include the native side-panel checklist", async () => {
  const [workflow, checklist] = await Promise.all([
    readFile(resolve(root, ".github/workflows/release.yml"), "utf8"),
    readFile(resolve(root, "docs/native-side-panel-smoke.md"), "utf8"),
  ]);

  assert.match(workflow, /docs\/native-side-panel-smoke\.md/);
  assert.match(workflow, /--draft/);
  assert.match(checklist, /automated Chrome 116 check passed/);
  assert.match(checklist, /current stable Chrome/);
  assert.match(checklist, /Do not publish the release/);
  assert.match(checklist, /Closing the native panel/);
  assert.match(checklist, /Navigating away from the PR review route/);
  assert.match(checklist, /console contains no uncaught errors/);
});
