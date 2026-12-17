// Intent: INR-63 approves stable personal arm64 release notices, not arbitrary downloads or release links.
import { createRequire } from "node:module";
import { strict as assert } from "node:assert";
import { test } from "node:test";

const { discover } = createRequire(import.meta.url)("../desktop/release-notices.cjs");
const release = {
  tag_name: "v0.2.0", draft: false, prerelease: false,
  html_url: "https://github.com/x7n/interview-roundbook/releases/tag/v0.2.0",
  assets: [{ name: "Interview-Roundbook-Personal-0.2.0-darwin-arm64.dmg", state: "uploaded", size: 84000000 }],
};

test("only a strictly newer stable personal arm64 release is offered", () => {
  assert.deepEqual(discover(release, "0.1.0"), { status: "available", version: "0.2.0", url: release.html_url });
  assert.deepEqual(discover(release, "0.2.0"), { status: "current", version: "0.2.0" });
  assert.deepEqual(discover(release, "0.10.0"), { status: "current", version: "0.2.0" });
  assert.deepEqual(discover({ ...release, assets: [{ name: "Interview-Roundbook-Fixture-0.2.0-darwin-arm64.dmg", state: "uploaded", size: 84000000 }] }, "0.1.0"), { status: "incompatible", version: "0.2.0" });
  assert.deepEqual(discover({ ...release, prerelease: true }, "0.1.0"), { status: "error" });
  assert.deepEqual(discover({ ...release, tag_name: "v0.2.0-rc.1" }, "0.1.0"), { status: "error" });
  assert.deepEqual(discover({ ...release, html_url: "https://example.com/releases/v0.2.0" }, "0.1.0"), { status: "error" });
});
