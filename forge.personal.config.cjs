const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { PERSONAL_FLAVOR } = require("./desktop/personal-home.cjs");
const { releaseIdentity } = require("./desktop/release-identity.cjs");
const version = require("./package.json").version;
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

module.exports = {
  packagerConfig: {
    icon: join(__dirname, "desktop/assets/personal-icon"),
    name: PERSONAL_FLAVOR.appName,
    executableName: "InterviewRoundbook",
    appBundleId: PERSONAL_FLAVOR.bundleId,
    buildVersion: releaseIdentity({ version, roundbookSource: { commit } }),
    asarIntegrityDigest: false,
    osxSign: false,
    ignore: require("./forge.config.cjs").packagerConfig.ignore,
    afterCopy: [({ buildPath }) => {
      const path = join(buildPath, "package.json");
      const manifest = JSON.parse(readFileSync(path, "utf8"));
      const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim().length > 0;
      writeFileSync(path, JSON.stringify({ ...manifest, roundbookFlavor: "personal", roundbookSource: { commit, dirty } }, null, 2));
    }],
  },
  makers: [],
};
