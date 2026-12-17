const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { PERSONAL_FLAVOR } = require("./desktop/personal-home.cjs");

module.exports = {
  packagerConfig: {
    name: PERSONAL_FLAVOR.appName,
    executableName: "InterviewRoundbook",
    appBundleId: PERSONAL_FLAVOR.bundleId,
    asarIntegrityDigest: false,
    osxSign: false,
    ignore: [/^\/(?!desktop(?:\/|$)|server(?:\/|$)|shared(?:\/|$)|catalog(?:\/|$)|dist(?:\/|$)|node_modules(?:\/|$)|package\.json$)/],
    afterCopy: [({ buildPath }) => {
      const path = join(buildPath, "package.json");
      const manifest = JSON.parse(readFileSync(path, "utf8"));
      const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim().length > 0;
      writeFileSync(path, JSON.stringify({ ...manifest, roundbookFlavor: "personal", roundbookSource: { commit, dirty } }, null, 2));
    }],
  },
  makers: [],
};
