import { api, utils } from "@electron-forge/core";
import { createRequire } from "node:module";
import { join } from "node:path";
import { personalNotices } from "./personal-notices.mjs";

const require = createRequire(import.meta.url);
const directory = process.cwd();
const config = require("../forge.personal.config.cjs");
utils.registerForgeConfigForDirectory(directory, config);
try {
  const builds = await api.package({ dir: directory, platform: "darwin", arch: "arm64", interactive: false });
  if (builds.length !== 1) throw new Error("Expected exactly one personal Mac bundle");
  const index = personalNotices(join(builds[0].packagedPath, `${config.packagerConfig.name}.app`));
  if (index.unresolved.length) console.warn(`Personal build is not cleared for distribution: ${index.unresolved.length} notice gaps. See Third-Party Notices/index.json.`);
} finally {
  utils.unregisterForgeConfigForDirectory(directory);
}
