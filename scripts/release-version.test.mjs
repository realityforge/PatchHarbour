import assert from "node:assert/strict";
import test from "node:test";
import { assertManifestVersion, chromeVersionFor } from "./release-version.mjs";

test("maps stable and beta versions to Chrome versions", () => {
  assert.equal(chromeVersionFor("0.1.0"), "0.1.0");
  assert.equal(chromeVersionFor("0.1.0-beta.1"), "0.1.0.1");
  assert.doesNotThrow(() =>
    assertManifestVersion("0.1.0-beta.1", {
      version: "0.1.0.1",
      version_name: "0.1.0-beta.1",
    }),
  );
});

test("rejects invalid and inconsistent versions", () => {
  assert.throws(() => chromeVersionFor("0.1.0-alpha.1"));
  assert.throws(() => chromeVersionFor("0.70000.0"));
  assert.throws(() => assertManifestVersion("0.1.0", { version: "0.1.1" }));
});
